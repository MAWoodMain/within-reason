import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTransport } from 'nodemailer';
import { createEmailProvider } from '../src/email/provider.js';
import { sendSignupCode } from '../src/email/signup.js';

const sendMail = vi.hoisted(() => vi.fn());
vi.mock('nodemailer', () => ({ createTransport: vi.fn(() => ({ sendMail })) }));

const from = 'signup@auth.example.com';
const smtp = { WITHIN_REASON_EMAIL_PROVIDER: 'smtp', WITHIN_REASON_EMAIL_FROM: from, SMTP_HOST: 'smtp.example.com' };
const recipient = 'player@example.com';

describe('account email provider', () => {
  beforeEach(() => vi.clearAllMocks());

  it('preserves Resend by default and rejects unknown providers', () => {
    expect(createEmailProvider({ WITHIN_REASON_EMAIL_FROM: from, RESEND_API_KEY: 'test' }).provider).toBe('resend');
    expect(() => createEmailProvider({ WITHIN_REASON_EMAIL_PROVIDER: 'typo' })).toThrow(/EMAIL_PROVIDER/);
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('requires STARTTLS before authenticating and sends both kinds of code', async () => {
    const { send } = createEmailProvider({ ...smtp, SMTP_USER: 'user', SMTP_PASSWORD: ' pass ' });
    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: smtp.SMTP_HOST, port: 587, secure: false, requireTLS: true, auth: { user: 'user', pass: ' pass ' },
    }));
    await sendSignupCode(send, recipient, '123456', 'id1');
    await sendSignupCode(send, recipient, '234567', 'id2', true);
    expect(sendMail.mock.calls[0][0]).toMatchObject({
      from: { address: from }, to: { address: recipient }, messageId: '<id1@auth.example.com>',
      text: expect.stringContaining('123456'), subject: 'Verify your Within Reason email',
    });
    expect(sendMail.mock.calls[1][0]).toMatchObject({
      text: expect.stringContaining('234567'), subject: expect.stringContaining('deletion'),
    });
  });

  it('uses implicit TLS on 465 and hides relay errors', async () => {
    const { send } = createEmailProvider({ ...smtp, SMTP_PORT: '465' });
    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ secure: true, port: 465, auth: undefined }));
    sendMail.mockRejectedValueOnce(new Error('sensitive relay error'));
    await expect(sendSignupCode(send, recipient, '123456', 'id')).rejects.toThrow(/^SMTP delivery failed$/);
  });

  it('rejects incomplete settings and invalid delivery fields', async () => {
    for (const invalid of [
      { SMTP_HOST: '' }, { SMTP_USER: 'user' }, { SMTP_PASSWORD: 'password' },
      { SMTP_PORT: '0' }, { SMTP_PORT: '65536' }, { SMTP_PORT: '587x' }, { WITHIN_REASON_EMAIL_FROM: 'invalid' },
    ]) expect(() => createEmailProvider({ ...smtp, ...invalid })).toThrow();
    expect(createTransport).not.toHaveBeenCalled();
    const { send } = createEmailProvider(smtp);
    await expect(sendSignupCode(send, recipient + ',other@example.com', '123456', 'id')).rejects.toThrow();
    await expect(sendSignupCode(send, recipient, '123456', 'id\n')).rejects.toThrow();
    expect(sendMail).not.toHaveBeenCalled();
  });
});
