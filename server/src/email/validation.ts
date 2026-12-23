// Accept a single bare mailbox, never a display name or a list of recipients.
export function isMailbox(address: string): boolean {
  return address.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/?^_\x60{|}~=-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(address);
}

export function senderAddress(env: NodeJS.ProcessEnv): string {
  const from = env.WITHIN_REASON_EMAIL_FROM?.trim();
  if (!from || !isMailbox(from)) throw new Error('Configure WITHIN_REASON_EMAIL_FROM with a bare email address');
  return from;
}

export function validateDelivery(recipient: string, requestId: string): void {
  if (!isMailbox(recipient) || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId)) {
    throw new Error('Invalid recipient or request ID');
  }
}
