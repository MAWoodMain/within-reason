import { describe, expect, it, vi } from 'vitest';
import { createResendSender } from '../src/email/resend.js';
import { sendSignupCode } from '../src/email/signup.js';

const env = { RESEND_API_KEY: 'fake-test-key', WITHIN_REASON_EMAIL_FROM: 'signup@auth.example.com' };
const recipient = 'player+test@example.com';

describe('signup email', () => {
  it('supports a different sender and keeps the code out of the subject', async () => {
    const send = vi.fn(async () => {});
    await sendSignupCode(send, recipient, '012345', 'challenge-1');
    expect(send).toHaveBeenCalledWith({
      recipient, requestId: 'challenge-1',
      subject: 'Verify your Within Reason email',
      text: expect.stringContaining('012345'),
    });
    expect(() => sendSignupCode(send, recipient, 'abcdef', 'challenge-2')).toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends one message per request and reuses the same delivery key for retries', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: 'simulated' }));
    const send = createResendSender(env, request);
    for (const id of ['id-1', 'id-1', 'id-2']) {
      await sendSignupCode(send, recipient, '012345', id);
    }
    expect(request.mock.calls.map(([, options]) =>
      new Headers(options?.headers).get('Idempotency-Key'),
    )).toEqual(['signup/id-1', 'signup/id-1', 'signup/id-2']);
    const [url, options] = request.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(options).toMatchObject({
      method: 'POST', redirect: 'error',
      headers: { Authorization: 'Bearer fake-test-key', 'Content-Type': 'application/json' },
    });
    expect(JSON.parse(String(options?.body))).toMatchObject({
      from: 'Within Reason <signup@auth.example.com>', to: [recipient],
      text: expect.stringContaining('012345'),
    });
  });

  it('rejects missing configuration, multiple recipients and header injection before sending', async () => {
    const request = vi.fn<typeof fetch>();
    expect(() => createResendSender({}, request)).toThrow(/Configure/);
    const send = createResendSender(env, request);
    for (const address of ['a@example.com,b@example.com', 'a@example.com\r\nBcc: b@example.com']) {
      await expect(sendSignupCode(send, address, '012345', 'id-1')).rejects.toThrow(/Invalid/);
    }
    await expect(sendSignupCode(send, recipient, '012345', 'id\n1')).rejects.toThrow(/Invalid/);
    expect(request).not.toHaveBeenCalled();
  });

  it('never passes provider error contents or transport details to callers', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('sensitive', { status: 429 }))
      .mockRejectedValueOnce(new Error('sensitive'));
    const send = createResendSender(env, request);
    await expect(sendSignupCode(send, recipient, '012345', 'id')).rejects.toThrow(/^Email request failed \(HTTP 429\)$/);
    await expect(sendSignupCode(send, recipient, '012345', 'id')).rejects.toThrow(/^Email service unavailable$/);
  });
});
