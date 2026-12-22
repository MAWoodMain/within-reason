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
): Promise<void> {
  if (!/^\d{6}$/.test(code)) throw new Error('Invalid signup code');
  return send({
    recipient,
    requestId,
    subject: 'Verify your Within Reason email',
    text: [
      'Enter this code in Within Reason to verify your email address:',
      code,
      'Never share this code. If you did not request it, ignore this email.',
    ].join('\n\n'),
  });
}
