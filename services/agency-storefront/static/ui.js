export const brand = document.querySelector('#brand').textContent;
export const live = document.documentElement.dataset.bank === 'live';
export const waiting = 'در انتظار اتصال به درگاه';
export const app = document.querySelector('#app');
export const account = document.querySelector('#account');
export const el = (q, parent = document) => parent.querySelector(q);
export const esc = (value) =>
  String(value ?? '').replace(
    /[<>"'&]/g,
    (s) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        s
      ],
  );
export const digits = (v) =>
  String(v)
    .replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))
    .replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
export const fa = (n) => BigInt(n).toLocaleString('fa-IR');
export function rial(n) {
  const v = BigInt(n);
  return fa(v) + ' ریال';
}
export function toman(n) {
  const v = BigInt(n);
  return (
    (v < 0n ? '−' : '') +
    fa((v < 0n ? -v : v) / 10n) +
    (v % 10n ? '٫' + fa(v < 0n ? -v % 10n : v % 10n) : '') +
    ' تومان'
  );
}
export const money = (n) =>
  '<strong class="amount">' +
  rial(n) +
  '</strong><small>' +
  toman(n) +
  '</small>';
export const day = (d) =>
  new Date(d).toLocaleDateString('fa-IR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
export const role = { MANAGER: 'مدیر آژانس', SALES: 'فروش', FINANCE: 'مالی' };
export const loading =
  '<p class="loading" role="status">در حال دریافت اطلاعات…</p>';
export const feedback = '<p class="feedback" aria-live="polite" hidden></p>';
export function notice(message, ok = false, parent = app) {
  const box = el('.feedback', parent);
  if (!box) return;
  box.textContent = message;
  box.hidden = !message;
  box.classList.toggle('success', ok);
  if (message) box.scrollIntoView({ block: 'nearest' });
}
export async function api(op, body, signal) {
  const headers = { Accept: 'application/json', 'x-agency-site': '1' };
  if (body) headers['Content-Type'] = 'application/json';
  let res, data;
  try {
    res = await fetch('/agency-sales/api/' + op, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
    data = await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(
      'ارتباط قطع شد. پیش از پرداخت مجدد، سوابق خرید را بررسی کنید.',
    );
  }
  if (
    res.status === 401 &&
    !['login', 'me', 'activate', 'invitation', 'activation-code'].includes(op)
  ) {
    location.assign('/agency-sales');
    throw new Error('دوباره وارد شوید.');
  }
  if (!res.ok) {
    const err = new Error(
      typeof data.detail === 'string'
        ? data.detail
        : 'درخواست انجام نشد. دوباره تلاش کنید.',
    );
    err.status = res.status;
    throw err;
  }
  return data;
}
export async function run(button, fn, parent = app) {
  if (button?.disabled) return;
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  }
  notice('', false, parent);
  try {
    await fn();
  } catch (err) {
    if (err.name !== 'AbortError') notice(err.message, false, parent);
  } finally {
    if (button) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }
}
export function toBank(token) {
  const form = document.createElement('form'),
    field = document.createElement('input');
  form.method = 'GET';
  form.action = 'https://sep.shaparak.ir/OnlinePG/SendToken';
  field.type = 'hidden';
  field.name = 'token';
  field.value = token;
  form.append(field);
  document.body.append(form);
  form.submit();
}
export const field = (title, key, attrs = '', value = '') =>
  '<label>' +
  esc(title) +
  '<input name="' +
  esc(key) +
  '" value="' +
  esc(value) +
  '" ' +
  attrs +
  '></label>';
export const password = (label, name, mode) =>
  `<div class="secret"><label for="pw-${name}">${esc(label)}</label>
  <div><input id="pw-${name}" name="${name}" type="password" maxlength="200" required dir="ltr" autocomplete="${mode}">
  <button type="button" aria-label="نمایش ${esc(label)}" aria-pressed="false" aria-controls="pw-${name}">
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3L21 21"/></svg></button></div></div>`;
export const icon = (name, size = 21) => {
  const items = {
    ticket:
      '<path d="M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v3m0 3v2m0 3v3"/>',
    wallet:
      '<path d="M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h15V8m0 4h-5v4h5"/>',
    history: '<path d="M3 6v5h5M3 11a9 9 0 1 1 2 7m7-11v5l3 2"/>',
    staff:
      '<circle cx="10" cy="8" r="4"/><path d="M3 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1m0-11h5m-2.5-2.5v5"/>',
    exit: '<path d="M11 4H4v16h7m-1-8h11m-5-5 5 5-5 5"/>',
    arrow: '<path d="M20 12H4m6-6-6 6 6 6"/>',
    check: '<path d="m5 12 4 4 10-10"/>',
    plane:
      '<path d="m3 13 7-3V4a2 2 0 0 1 4 0v6l7 3v2l-7-1v5l2 1v2l-4-1-4 1v-2l2-1v-5l-7 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    shield:
      '<path d="M12 2c3 2 5 3 8 3v7c0 4-4 8-8 10-4-2-8-6-8-10V5q4 0 8-3zm-4 9 3 3 5-5"/>',
  };
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    items[name] +
    '</svg>'
  );
};
