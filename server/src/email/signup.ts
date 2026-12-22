export interface SignupMessage {
  recipient: string;
  subject: string;
  text: string;
  /** Stable, random identifier for this challenge, reused for delivery retries. */
  requestId: string;
}

export type SendEmail = (message: SignupMessage) => Promise<void>;

export function sendSignupCode(
  send: SendEmail,
  recipient: string,
  code: string,
  requestId: string,
  deleting = false,
): Promise<void> {
  if (!/^\d{6}$/.test(code)) throw new Error('Invalid signup code');
  return send({
    recipient,
    requestId,
    subject: deleting ? 'Confirm permanent deletion of your Within Reason account' : 'Verify your Within Reason email',
    text: [
      deleting
        ? 'Only enter this code to permanently delete your Within Reason account. It expires in 10 minutes.'
        : 'Enter this code in Within Reason to verify your email address:',
      code,
      'Never share this code. If you did not request it, ignore this email.',
    ].join('\n\n'),
  });
}
