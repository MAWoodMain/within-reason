import { randomUUID } from 'node:crypto';
import { createEmailProvider } from './provider.js';
import { sendSignupCode } from './signup.js';

// No valid challenge is issued or stored.
try {
  const { provider, send } = createEmailProvider();
  const recipient = provider === 'smtp' ? process.env.WITHIN_REASON_EMAIL_TEST_TO?.trim() : 'delivered@resend.dev';
  if (!recipient) throw new Error('Set WITHIN_REASON_EMAIL_TEST_TO to your test inbox for SMTP');
  await sendSignupCode(send, recipient, '000000', randomUUID());
  console.log(provider === 'smtp'
    ? 'SMTP relay accepted the test email. Check your test inbox.'
    : 'Resend accepted the simulator email. Check the delivery event in Resend.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Email check failed');
  process.exitCode = 1;
}
