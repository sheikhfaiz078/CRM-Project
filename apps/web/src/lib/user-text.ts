import type { IdentityInvitation, PasswordReset } from './types';

/** What happened with the sign-in invitation, in words for the person managing users. */
export const INVITATION_TEXT: Record<IdentityInvitation, string> = {
  sent: 'Invitation e-mailed. They sign in with their e-mail address and the temporary password in it.',
  already_registered: 'They already have a sign-in and can sign in now.',
  not_configured: 'Saved. Sign-in is not set up on this server, so no invitation e-mail was sent.',
  phone_required:
    'Saved, but the sign-in service needs a mobile number. Add the mobile number and resend the invitation.',
  failed:
    'Saved, but Amazon Cognito did not send the invitation (the API may have no AWS access here). Try "Resend invitation" later.',
};

export const RESET_TEXT: Record<PasswordReset, string> = {
  sent: 'Amazon Cognito e-mailed them a code to set a new password.',
  not_registered: 'This person has no sign-in yet. Resend the invitation instead.',
  not_configured: 'Sign-in is not set up on this server, so no reset e-mail was sent.',
  failed:
    'Amazon Cognito did not send the reset e-mail (the API may have no AWS access here). Try again later.',
};

/**
 * The five user types map to roles. Super Admin is the locked Administrator role; the others are
 * default roles each organisation can adjust.
 */
export const USER_TYPES: Record<string, string> = {
  admin: 'Super Admin',
  company_admin: 'Company Admin',
  sales_manager: 'Sales Manager',
  sales_executive: 'Sales Executive',
  accounts: 'Accounts User',
};
