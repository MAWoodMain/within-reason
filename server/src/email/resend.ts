import type { SendEmail } from './signup.js';
import { senderAddress, validateDelivery } from './validation.js';

export function createResendSender(
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): SendEmail {
  const key = env.RESEND_API_KEY?.trim();
  const from = senderAddress(env);
  if (!key) throw new Error('Configure RESEND_API_KEY');

  return async ({ recipient, subject, text, requestId }) => {
    validateDelivery(recipient, requestId);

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
