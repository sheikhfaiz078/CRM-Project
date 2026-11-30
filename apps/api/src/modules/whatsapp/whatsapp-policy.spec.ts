import {
  consentKeyword,
  isTemporaryFailure,
  MAX_ATTEMPTS,
  nextRetryAt,
  parseInbound,
  renderTemplateBody,
  serviceWindowOpen,
  templateMessage,
  templateParameterProblem,
  templateShape,
} from './whatsapp-policy';

describe('WhatsApp policy', () => {
  describe('24-hour customer-service window', () => {
    const now = Date.parse('2026-11-28T12:00:00Z');
    it('is open for 24 hours after the last customer message', () => {
      expect(serviceWindowOpen(new Date('2026-11-27T12:00:01Z'), now)).toBe(true);
      expect(serviceWindowOpen(new Date('2026-11-27T12:00:00Z'), now)).toBe(false);
      expect(serviceWindowOpen(null, now)).toBe(false);
    });
  });

  describe('templates', () => {
    const positional = [
      { type: 'HEADER', format: 'DOCUMENT' },
      { type: 'BODY', text: 'Dear {{1}}, invoice {{2}} for {{3}} is due on {{4}}. {{2}} again.' },
      { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Stop' }] },
    ];

    it('reads positional placeholders once, in number order, and the header type', () => {
      const shape = templateShape(positional);
      expect(shape).toMatchObject({
        bodyPlaceholders: ['1', '2', '3', '4'],
        named: false,
        header: 'DOCUMENT',
      });
      expect(shape.unsupported).toBeNull();
    });

    it('reads named placeholders in order of appearance', () => {
      const shape = templateShape([{ type: 'BODY', text: 'Hi {{customer_name}}, {{amount}} is due' }]);
      expect(shape).toMatchObject({
        bodyPlaceholders: ['customer_name', 'amount'],
        named: true,
        header: 'NONE',
      });
      expect(templateMessage(shape, { name: 't', language: 'en', bodyParameters: ['Asha', '₹100'] })).toEqual(
        {
          name: 't',
          language: { code: 'en' },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', parameter_name: 'customer_name', text: 'Asha' },
                { type: 'text', parameter_name: 'amount', text: '₹100' },
              ],
            },
          ],
        },
      );
    });

    it('marks templates whose header or buttons need values as not sendable', () => {
      expect(templateShape([{ type: 'HEADER', format: 'IMAGE' }]).unsupported).toBe('its header is image');
      expect(templateShape([{ type: 'HEADER', format: 'TEXT', text: 'Hi {{1}}' }]).unsupported).toBe(
        'its header has a variable',
      );
      expect(
        templateShape([{ type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://x.test/{{1}}' }] }])
          .unsupported,
      ).toBe('it has a button that needs a value');
      expect(templateShape([{ type: 'HEADER', format: 'TEXT', text: 'Hello' }]).unsupported).toBeNull();
    });

    it('checks the number and form of values the way Meta does', () => {
      const shape = templateShape(positional);
      expect(templateParameterProblem(shape, ['a', 'b', 'c', 'd'])).toBeNull();
      expect(templateParameterProblem(shape, ['a'])).toBe(
        'this template needs 4 values ({{1}}, {{2}}, {{3}}, {{4}}), but 1 was given',
      );
      expect(templateParameterProblem(shape, ['a', '', 'c', 'd'])).toMatch(/^value 2 must not be empty/);
      expect(templateParameterProblem(shape, ['a', 'b\nc', 'c', 'd'])).toMatch(/^value 2/);
      expect(templateParameterProblem(shape, ['a', 'b', 'c', 'd      e'])).toMatch(/^value 4/);
      expect(templateParameterProblem(templateShape([]), ['x'])).toBe(
        'this template takes no values, but 1 were given',
      );
    });

    it('renders the body for the history and builds the document header', () => {
      const shape = templateShape(positional);
      const values = ['Asha', 'INV/26-27/0001', '₹1,000.00', '5 Dec 2026'];
      expect(renderTemplateBody(shape, values)).toBe(
        'Dear Asha, invoice INV/26-27/0001 for ₹1,000.00 is due on 5 Dec 2026. INV/26-27/0001 again.',
      );
      const message = templateMessage(
        shape,
        { name: 'reminder', language: 'en', bodyParameters: values },
        { id: 'media-1', filename: 'invoice.pdf' },
      );
      expect(message.components?.[0]).toEqual({
        type: 'header',
        parameters: [{ type: 'document', document: { id: 'media-1', filename: 'invoice.pdf' } }],
      });
      expect(message.components?.[1]).toMatchObject({ type: 'body' });
      expect((message.components?.[1] as { parameters: unknown[] }).parameters).toHaveLength(4);
    });
  });

  describe('failures and retries', () => {
    it('retries only failures Meta did not process', () => {
      expect(isTemporaryFailure(429, '130429')).toBe(true);
      expect(isTemporaryFailure(500, '131000')).toBe(true);
      expect(isTemporaryFailure(400, '131056')).toBe(true);
      expect(isTemporaryFailure(0, 'NETWORK')).toBe(true);
      expect(isTemporaryFailure(0, 'NETWORK_UNCERTAIN')).toBe(false);
      expect(isTemporaryFailure(400, '131026')).toBe(false);
      expect(isTemporaryFailure(400, '131047')).toBe(false);
      expect(isTemporaryFailure(400, '132000')).toBe(false);
    });

    it('waits 30 s, 2, 10 and 30 minutes, then gives up after five attempts', () => {
      const now = new Date('2026-11-28T12:00:00Z');
      expect(nextRetryAt(1, now)?.toISOString()).toBe('2026-11-28T12:00:30.000Z');
      expect(nextRetryAt(2, now)?.toISOString()).toBe('2026-11-28T12:02:00.000Z');
      expect(nextRetryAt(4, now)?.toISOString()).toBe('2026-11-28T12:30:00.000Z');
      expect(nextRetryAt(MAX_ATTEMPTS, now)).toBeNull();
      expect(MAX_ATTEMPTS).toBe(5);
    });
  });

  describe('opt-out keywords', () => {
    it('recognises messages that are only a keyword', () => {
      expect(consentKeyword('stop')).toBe('opted_out');
      expect(consentKeyword('  STOP! ')).toBe('opted_out');
      expect(consentKeyword('Stop promotions')).toBe('opted_out');
      expect(consentKeyword('opt-out')).toBe('opted_out');
      expect(consentKeyword('Start')).toBe('opted_in');
      expect(consentKeyword('please stop the delivery')).toBeNull();
      expect(consentKeyword(undefined)).toBeNull();
    });
  });

  describe('inbound messages', () => {
    const base = { id: 'wamid.1', from: '919800000001', timestamp: '1764331200' };

    it('keeps text, replies and media details', () => {
      expect(
        parseInbound({ ...base, type: 'text', text: { body: 'Hi' }, context: { id: 'wamid.0' } }),
      ).toEqual({
        type: 'text',
        content: { text: 'Hi', replyTo: 'wamid.0' },
        text: 'Hi',
      });
      expect(
        parseInbound({
          ...base,
          type: 'document',
          document: { id: 'm1', mime_type: 'application/pdf', filename: 'PO-77.pdf', caption: 'Our PO' },
        }),
      ).toEqual({
        type: 'document',
        content: { media: { id: 'm1', mimeType: 'application/pdf', fileName: 'PO-77.pdf' }, text: 'Our PO' },
        text: 'Our PO',
      });
      expect(
        parseInbound({ ...base, type: 'image', image: { id: 'm2', mime_type: 'image/jpeg' } }).text,
      ).toBe('(image)');
    });

    it('turns buttons, list replies, locations and reactions into readable entries', () => {
      expect(
        parseInbound({ ...base, type: 'button', button: { text: 'Stop promotions', payload: 'STOP' } }),
      ).toMatchObject({
        type: 'interactive',
        text: 'Stop promotions',
      });
      expect(
        parseInbound({
          ...base,
          type: 'interactive',
          interactive: { type: 'list_reply', list_reply: { id: 'x', title: 'Treadmills' } },
        }).text,
      ).toBe('Treadmills');
      expect(
        parseInbound({
          ...base,
          type: 'location',
          location: { latitude: 19.1, longitude: 72.8, name: 'Gym', address: 'Andheri' },
        }).text,
      ).toBe('Gym, Andheri');
      expect(
        parseInbound({ ...base, type: 'reaction', reaction: { message_id: 'wamid.9', emoji: 'x' } }),
      ).toMatchObject({
        type: 'reaction',
        content: { reactedTo: 'wamid.9' },
      });
      expect(parseInbound({ ...base, type: 'unsupported' })).toMatchObject({
        type: 'other',
        text: '(unsupported)',
      });
    });
  });
});
