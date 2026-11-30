import { createSign, generateKeyPairSync } from 'node:crypto';
import {
  interpretSesEvent,
  isSnsUrl,
  snsSignatureValid,
  snsStringToSign,
  type SnsMessage,
} from './ses-events';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

function signed(message: Omit<SnsMessage, 'Signature'>, version: '1' | '2' = '2'): SnsMessage {
  const draft = { ...message, SignatureVersion: version, Signature: '' };
  const signature = createSign(version === '2' ? 'RSA-SHA256' : 'RSA-SHA1')
    .update(snsStringToSign(draft))
    .sign(privateKey, 'base64');
  return { ...draft, Signature: signature };
}

const notification = {
  Type: 'Notification',
  MessageId: 'sns-1',
  TopicArn: 'arn:aws:sns:ap-south-1:123456789012:ses-events',
  Message: '{"eventType":"Delivery"}',
  Timestamp: '2026-11-28T10:00:00.000Z',
  SignatureVersion: '2',
  SigningCertURL: 'https://sns.ap-south-1.amazonaws.com/SimpleNotificationService-abc.pem',
};

describe('SES events through SNS', () => {
  it('builds the string SNS signs, in the documented order', () => {
    expect(snsStringToSign({ ...notification, Signature: '' })).toBe(
      'Message\n{"eventType":"Delivery"}\nMessageId\nsns-1\nTimestamp\n2026-11-28T10:00:00.000Z\n' +
        'TopicArn\narn:aws:sns:ap-south-1:123456789012:ses-events\nType\nNotification\n',
    );
    expect(
      snsStringToSign({
        ...notification,
        Type: 'SubscriptionConfirmation',
        Token: 't',
        SubscribeURL: 'https://sns.ap-south-1.amazonaws.com/?Action=ConfirmSubscription',
        Signature: '',
      }),
    ).toContain('SubscribeURL\nhttps://sns.ap-south-1.amazonaws.com/?Action=ConfirmSubscription\nTimestamp');
  });

  it('accepts valid signatures (versions 1 and 2) and rejects any change', () => {
    expect(snsSignatureValid(signed(notification), publicPem)).toBe(true);
    expect(snsSignatureValid(signed(notification, '1'), publicPem)).toBe(true);
    const tampered = { ...signed(notification), Message: '{"eventType":"Bounce"}' };
    expect(snsSignatureValid(tampered, publicPem)).toBe(false);
    expect(snsSignatureValid({ ...signed(notification), SignatureVersion: '3' }, publicPem)).toBe(false);
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
      type: 'spki',
      format: 'pem',
    });
    expect(snsSignatureValid(signed(notification), other.toString())).toBe(false);
  });

  it('only trusts Amazon SNS HTTPS addresses', () => {
    expect(isSnsUrl(notification.SigningCertURL, true)).toBe(true);
    expect(isSnsUrl('https://sns.cn-north-1.amazonaws.com.cn/cert.pem', true)).toBe(true);
    expect(isSnsUrl('http://sns.ap-south-1.amazonaws.com/cert.pem', true)).toBe(false);
    expect(isSnsUrl('https://sns.ap-south-1.amazonaws.com.evil.test/cert.pem', true)).toBe(false);
    expect(isSnsUrl('https://evil.test/sns.ap-south-1.amazonaws.com/cert.pem', true)).toBe(false);
    expect(isSnsUrl('https://sns.ap-south-1.amazonaws.com/cert.txt', true)).toBe(false);
    expect(isSnsUrl('not a url')).toBe(false);
  });

  it('reads delivery, bounce, complaint, delay and reject events', () => {
    expect(
      interpretSesEvent({
        eventType: 'Delivery',
        delivery: { timestamp: '2026-11-28T10:00:01Z', recipients: ['A@x.test'], smtpResponse: '250 OK' },
      }),
    ).toMatchObject({ type: 'delivery', status: 'delivered', recipients: ['a@x.test'], detail: '250 OK' });
    expect(
      interpretSesEvent({
        eventType: 'Bounce',
        bounce: {
          bounceType: 'Permanent',
          bounceSubType: 'NoEmail',
          bouncedRecipients: [
            { emailAddress: 'gone@x.test', diagnosticCode: 'smtp; 550 5.1.1 user unknown' },
          ],
        },
      }),
    ).toMatchObject({
      status: 'bounced',
      recipients: ['gone@x.test'],
      detail: 'Permanent (NoEmail): smtp; 550 5.1.1 user unknown',
    });
    expect(
      interpretSesEvent({
        notificationType: 'Complaint',
        complaint: { complainedRecipients: [{ emailAddress: 'c@x.test' }], complaintFeedbackType: 'abuse' },
      }),
    ).toMatchObject({ type: 'complaint', status: 'complained', detail: 'Marked as spam (abuse)' });
    expect(
      interpretSesEvent({
        eventType: 'DeliveryDelay',
        deliveryDelay: { delayType: 'MailboxFull', delayedRecipients: [{ emailAddress: 'd@x.test' }] },
      }),
    ).toMatchObject({ type: 'delivery_delay', status: 'delayed', detail: 'MailboxFull' });
    expect(interpretSesEvent({ eventType: 'Reject', reject: { reason: 'Bad content' } })).toMatchObject({
      status: 'failed',
      detail: 'Rejected by SES: Bad content',
    });
    expect(interpretSesEvent({ eventType: 'Open' })).toMatchObject({ type: 'open', status: null });
  });
});
