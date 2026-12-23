import { createTransport } from 'nodemailer';
import { createResendSender } from './resend.js';
import type { SendEmail } from './signup.js';
import { senderAddress, validateDelivery } from './validation.js';

export function createEmailProvider(env: NodeJS.ProcessEnv = process.env): {
  provider: 'resend' | 'smtp';
  send: SendEmail;
} {
  const provider = env.WITHIN_REASON_EMAIL_PROVIDER?.trim().toLowerCase() || 'resend';
  if (provider === 'resend') return { provider, send: createResendSender(env) };
  if (provider !== 'smtp') throw new Error('Set WITHIN_REASON_EMAIL_PROVIDER to resend or smtp');

  const from = senderAddress(env);
  const host = env.SMTP_HOST?.trim();
  const port = env.SMTP_PORT?.trim() || '587';
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASSWORD;
  if (!host || /[\s/@]/.test(host)) throw new Error('Configure SMTP_HOST with a relay hostname');
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('Set SMTP_PORT to a port between 1 and 65535');
  }
  if (!!user !== !!pass) throw new Error('Set both SMTP_USER and SMTP_PASSWORD or leave both unset');

  const secure = Number(port) === 465;
  const transport = createTransport({
    host, port: Number(port), secure, requireTLS: !secure,
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
  });
  const send: SendEmail = async ({ recipient, requestId, subject, text }) => {
    validateDelivery(recipient, requestId);
    try {
      await transport.sendMail({
        from: { name: 'Within Reason', address: from },
        to: { name: '', address: recipient },
        subject, text,
        messageId: '<' + requestId + '@' + from.split('@')[1] + '>',
      });
    } catch {
      // Relay replies may contain credentials, addresses or message contents.
      throw new Error('SMTP delivery failed');
    }
  };
  return { provider, send };
}
