import type { SendEmail } from './signup.js';

// Accept a single bare mailbox, never a display name or a list of recipients.
export function isMailbox(address: string): boolean {
  return address.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/?^_\x60{|}~=-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(address);
}

export function createResendSender(
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): SendEmail {
  const key = env.RESEND_API_KEY?.trim();
  const from = env.WITHIN_REASON_EMAIL_FROM?.trim();
  if (!key || !from || !isMailbox(from)) {
    throw new Error('Configure RESEND_API_KEY and WITHIN_REASON_EMAIL_FROM');
  }

  return async ({ recipient, subject, text, requestId }) => {
    if (!isMailbox(recipient) || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId)) {
      throw new Error('Invalid recipient or request ID');
    }

    let response: Response;
    try {
      response = await request('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'signup/' + requestId,
        },
        body: JSON.stringify({
          from: 'Within Reason <' + from + '>',
          to: [recipient],
          subject,
          text,
        }),
      });
    } catch {
      // Transport errors may contain credentials and message contents.
      throw new Error('Email service unavailable');
    }
    if (!response.ok) throw new Error('Email request failed (HTTP ' + response.status + ')');
  };
}
