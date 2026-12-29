import { afterEach, expect, it, vi } from 'vitest';
import { sendAgencyCode } from './agency-otp';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('uses the login template and treats a provider rejection as failure', async () => {
  vi.stubEnv('SMSIR_LOGIN_TEMPLATE_ID', '123');
  vi.stubEnv('SMSIR_CODE_PARAMETER_NAME', 'Code');
  vi.stubEnv('SMSIR_API_KEY', 'fake');
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ status: 1 }))
    .mockResolvedValueOnce(Response.json({ status: 0 }));
  vi.stubGlobal('fetch', send);
  await sendAgencyCode('09120000000', '123456');
  expect(JSON.parse(send.mock.calls[0]![1].body)).toEqual({
    mobile: '09120000000',
    templateId: 123,
    parameters: [{ name: 'Code', value: '123456' }],
  });
  await expect(sendAgencyCode('09120000000', '123456')).rejects.toThrow();
  vi.stubEnv('SMSIR_LOGIN_TEMPLATE_ID', '');
  await expect(sendAgencyCode('09120000000', '123456')).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(2);
});
