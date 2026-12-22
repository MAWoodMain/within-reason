import { randomUUID } from 'node:crypto';
import { createResendSender } from './resend.js';
import { sendSignupCode } from './signup.js';

// Only Resend's simulator. No valid challenge is issued or stored.
try {
  await sendSignupCode(createResendSender(), 'delivered@resend.dev', '000000', randomUUID());
  console.log('Resend accepted the simulator email. Check the delivery event in Resend.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Email check failed');
  process.exitCode = 1;
}
