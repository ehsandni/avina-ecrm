import { ServiceUnavailableException } from '@nestjs/common';

export async function sendAgencyCode(mobile: string, code: string) {
  const key = process.env.SMSIR_API_KEY;
  const templateId = Number(process.env.SMSIR_LOGIN_TEMPLATE_ID);
  const name = process.env.SMSIR_CODE_PARAMETER_NAME || 'Code';
  const unavailable = () =>
    new ServiceUnavailableException(
      'ارسال کد ورود انجام نشد. یک دقیقه دیگر تلاش کنید.',
    );
  if (!key || !Number.isSafeInteger(templateId) || templateId <= 0)
    throw unavailable();
  try {
    const response = await fetch('https://api.sms.ir/v1/send/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-KEY': key,
        Accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        mobile,
        templateId,
        parameters: [{ name, value: code }],
      }),
    });
    const data = (await response.json()) as { status?: number | string };
    if (!response.ok || String(data.status) !== '1') throw unavailable();
  } catch {
    throw unavailable();
  }
}
