import {
  app,
  account,
  el,
  brand,
  live,
  waiting,
  esc,
  icon,
  api,
  run,
  notice,
  feedback,
  loading,
  field,
  password,
  role,
  money,
  rial,
  toman,
  day,
  digits,
  toBank,
} from './ui.js';
import { book } from './booking.js';
let me, controller;
const activation = location.hash.match(/^#activate=([A-Za-z0-9_-]{43})$/)?.[1];
if (activation) history.replaceState(null, '', '/agency-sales');
const tabTitles = {
  ticket: 'خرید و ثبت قرارداد',
  history: 'سوابق خرید',
  wallet: 'کیف پول',
  staff: 'کارکنان آژانس',
};
const validPhone =
  'dir="ltr" type="tel" autocomplete="tel" required maxlength="13" placeholder="09xxxxxxxxx"';
const fullName = field(
  'نام و نام خانوادگی',
  'fullName',
  'required minlength="2" maxlength="120" autocomplete="name"',
);
const phone = field('شماره موبایل', 'mobile', validPhone);
const note =
  '<label>توضیحات (اختیاری)<textarea name="note" rows="2" maxlength="700"></textarea></label>';
const send = (name) =>
  '<button class="primary" type="submit">' +
  esc(name) +
  icon('arrow', 18) +
  '</button>';
const actions = {
  join: 'ارسال درخواست همکاری',
  activate: 'ارسال کد ورود',
  login: 'ورود به پنل',
};
const banner = `<aside class="art"><div class="wordmark"><span>AGENCY</span> / PARTNERS</div>
  <div><h2>از انتخاب سفر<br>تا ثبت قرارداد</h2></div>
  <svg class="route" viewBox="0 0 460 190" fill="none" aria-hidden="true">
   <path d="M-20 174C70 180 153 126 222 64C299 -4 378 1 487 103" stroke="currentColor" stroke-dasharray="5 8" stroke-width="2"/>
   <circle cx="69" cy="161" r="15" stroke="currentColor" opacity=".36"/><circle cx="69" cy="161" r="5" fill="white"/>
   <circle cx="384" cy="38" r="15" stroke="currentColor" opacity=".36"/><circle cx="384" cy="38" r="5" fill="white"/>
   <path transform="translate(222 63) rotate(51)" fill="white" d="M0 -42Q6 -42 6 -23V-10L39 8V14L6 5L4 26L14 34V38L0 34L-14 38V34L-4 26L-6 5L-39 14V8L-6 -10V-23Q-6 -42 0 -42Z"/>
  </svg><div class="art-note">${icon('shield')} دسترسی ویژهٔ آژانس‌های همکار ${esc(brand)}</div></aside>`;
function entrance(mode = 'login', message = '', username = '') {
  me = null;
  account.replaceChildren();
  const join = mode === 'join',
    activate = mode === 'activate';
  const fields = join
    ? field(
        'نام آژانس',
        'agencyName',
        'required minlength="2" maxlength="160" autocomplete="organization"',
      ) +
      fullName +
      phone +
      note
    : activate
      ? field(
          'نام کاربری',
          'identity',
          'readonly dir="ltr" autocomplete="username"',
          username,
        ) +
        password('رمز جدید', 'password', 'new-password') +
        password('تکرار رمز', 'again', 'new-password')
      : field(
          'نام کاربری یا موبایل',
          'identity',
          'required dir="ltr" autocomplete="username" maxlength="80"',
        ) + password('رمز عبور', 'password', 'current-password');
  app.innerHTML = `<div class="access panel"><article><div>
  <h1>${join ? 'درخواست همکاری' : activate ? 'فعال‌سازی حساب' : 'ورود آژانس‌ها'}</h1>
  <p>${join ? 'درخواست شما برای بررسی به واحد همکاری با آژانس‌ها ارسال می‌شود.' : activate ? 'رمز عبور و تکرار آن را وارد کنید.' : 'با حساب آژانس خود وارد شوید.'}</p>
  <form class="stack" id="entry">${fields}${feedback}${send(actions[mode])}</form>
  <div class="links">${join || activate ? '' : 'هنوز حساب ندارید؟'} <button id="switch">${join || activate ? 'بازگشت به ورود' : 'درخواست همکاری'}</button></div>
 </div></article>${banner}</div>`;
  el('#switch').onclick = () => entrance(join || activate ? 'login' : 'join');
  for (const toggle of app.querySelectorAll('.secret button')) {
    toggle.onclick = () => {
      const input = toggle.previousElementSibling;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.setAttribute('aria-pressed', String(show));
    };
  }
  if (message) notice(message, true);
  el('#entry').onsubmit = (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const body = Object.fromEntries(new FormData(f));
    run(el('button[type="submit"]', f), async () => {
      if (join) {
        body.mobile = digits(body.mobile.trim());
      }
      if (activate) {
        if (body.password !== body.again)
          throw new Error('دو رمز یکسان نیستند.');
        if (Array.from(body.password.trim()).length < 5)
          throw new Error('رمز باید حداقل ۵ نویسه باشد.');
        await api('activation-code', { token: activation });
        if (f.isConnected) verifyCode(f, username, body.password);
        return;
      }
      await api(mode, body);
      if (join) return entrance('login', 'درخواست همکاری برای بررسی ثبت شد.');
      await start();
    });
  };
}
function verifyCode(f, username, passwordValue) {
  el('.access article p').textContent =
    'کد ورود پیامک‌شده به موبایل ثبت‌شده را وارد کنید. این کد ۳ دقیقه اعتبار دارد.';
  f.innerHTML = `<bdi>${esc(username)}</bdi>${field('کد ورود', 'code', 'required inputmode="numeric" dir="ltr" maxlength="6" autocomplete="one-time-code"')}${feedback}${send('تأیید و ساخت حساب')}<button type="button" id="resend">ارسال مجدد کد</button>`;
  const input = f.elements.namedItem('code');
  input.focus();
  const resend = el('#resend');
  function countdown() {
    const until = Date.now() + 60000;
    resend.disabled = true;
    function tick() {
      if (!f.isConnected) return;
      const left = Math.ceil((until - Date.now()) / 1000);
      resend.textContent =
        left > 0 ? 'ارسال مجدد تا ' + left + ' ثانیه' : 'ارسال مجدد کد';
      if (left > 0) setTimeout(tick, 1000);
      else resend.disabled = false;
    }
    tick();
  }
  countdown();
  resend.onclick = () =>
    run(null, async () => {
      countdown();
      await api('activation-code', { token: activation });
      if (f.isConnected) {
        input.value = '';
        input.focus();
        notice('کد جدید ارسال شد.', true);
      }
    });
  f.onsubmit = (event) => {
    event.preventDefault();
    run(el('button[type="submit"]', f), async () => {
      const code = digits(input.value.trim());
      if (!/^[0-9]{6}$/.test(code)) throw new Error('کد ۶ رقمی را وارد کنید.');
      await api('activate', {
        token: activation,
        password: passwordValue,
        code,
      });
      entrance(
        'login',
        'حساب شما ساخته شد. با نام کاربری و رمز خود وارد شوید.',
      );
      el('[name="identity"]').value = username;
    });
  };
}
function display(view) {
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  const sections = Object.keys(tabTitles).filter(
    (k) =>
      (k !== 'staff' || me.role === 'MANAGER') &&
      (k !== 'ticket' || me.role !== 'FINANCE'),
  );
  if (!sections.includes(view)) view = sections[0];
  account.innerHTML = `<span class="user"><b>${esc(me.fullName)}</b><small>${esc(role[me.role])} · <bdi>${esc(me.username)}</bdi></small></span><button id="exit" aria-label="خروج از حساب" title="خروج">${icon('exit')}</button>`;
  el('#exit').onclick = () =>
    run(el('#exit'), async () => {
      await api('logout', {});
      location.replace('/agency-sales');
    });
  app.innerHTML = `<div class="hero"><div><small>پنل همکاران</small><h1>${esc(me.agencyName)}</h1></div>
   <button id="balance" class="balance">${icon('wallet')}<span>اعتبار قابل استفاده<b>${toman(me.wallet.balance)}</b></span></button></div>
   <nav aria-label="خدمات آژانس">${sections.map((k) => `<button data-tab="${k}" aria-current="${view === k ? 'page' : 'false'}">${icon(k)}${tabTitles[k]}</button>`).join('')}</nav>
   <section id="workspace">${feedback}${loading}</section>`;
  for (const btn of app.querySelectorAll('[data-tab]'))
    btn.onclick = () => display(btn.dataset.tab);
  el('#balance').onclick = () => display('wallet');
  const root = el('#workspace');
  const open = async (target) => {
    me = await api('me');
    display(target);
  };
  run(
    null,
    async () => {
      if (view === 'ticket') return book(root, me, open, signal);
      if (view === 'history') return historyView(root, signal);
      if (view === 'wallet') {
        const fresh = await api('me', undefined, signal);
        if (signal.aborted) return;
        me = fresh;
        el('#balance b').textContent = toman(me.wallet.balance);
        return wallet(root);
      }
      team(root);
    },
    root,
  );
}
function team(root) {
  root.innerHTML = `<section class="panel box narrow"><h2>درخواست حساب برای همکار</h2>
  <p>حساب جدید پس از بررسی و تأیید واحد فروش فعال می‌شود.</p>
  <form class="stack">${fullName}${phone}<label>نقش<select name="requestedRole"><option value="SALES">فروش</option><option value="FINANCE">مالی</option></select></label>${note}${feedback}${send('ارسال برای تأیید')}</form></section>`;
  el('form', root).onsubmit = (e) => {
    e.preventDefault();
    const f = e.currentTarget,
      data = Object.fromEntries(new FormData(f));
    run(
      el('button', f),
      async () => {
        await api('staff', { ...data, mobile: digits(data.mobile.trim()) });
        f.reset();
        notice('درخواست برای تأیید ارسال شد.', true, root);
      },
      root,
    );
  };
}
const movement = {
  GRANT: 'اعتبار دستی',
  TOPUP: 'شارژ آنلاین',
  SPEND: 'خرید اعتباری',
  REFUND: 'برگشت وجه',
};
function wallet(root) {
  const w = me.wallet;
  const rows = w.entries
    .map(
      (
        e,
      ) => `<div class="item"><div><b>${movement[e.kind]}</b><small>${day(e.createdAt)}</small></div>
   <span>آنلاین<b>${rial(e.onlineDelta)}</b></span><span>دستی<b>${rial(e.manualDelta)}</b></span>
   <div>${money(BigInt(e.manualDelta) + BigInt(e.onlineDelta))}</div></div>`,
    )
    .join('');
  root.innerHTML = `<div class="wallet-grid"><div class="panel box">
  <h2>کیف پول ${esc(brand)}</h2><p>اعتبار فقط در همین شرکت قابل استفاده است. ابتدا شارژ آنلاین شما و سپس اعتبار دستی مصرف می‌شود.</p>
  <div class="stats">${[
    ['شارژ آنلاین شما', w.onlineIn, w.onlineBalance],
    ['اعتبار اعطایی شرکت', w.manualIn, w.manualBalance],
    ['مصرف خالص', w.spent],
    ['مانده قابل استفاده', w.balance],
  ]
    .map(
      ([label, v, left]) =>
        `<div><p>${label}</p>${money(v)}${left != null ? '<small>مانده ' + toman(left) + '</small>' : ''}</div>`,
    )
    .join('')}</div>
  </div><section class="panel box"><h2>شارژ آنلاین</h2>
  ${me.role === 'SALES' ? '<p>شارژ کیف پول از حساب مدیر یا مالی امکان‌پذیر است.</p>' : `<form class="stack">${field('مبلغ به ریال', 'amount', 'required maxlength="16" dir="ltr" inputmode="numeric" autocomplete="off" ' + (live ? '' : 'disabled'))}<small id="toman"></small>${feedback}<button class="primary" ${live ? '' : 'disabled'}>${live ? 'پرداخت از درگاه' : waiting}</button></form>`}
  </section></div><div class="panel box"><h2>آخرین تراکنش‌ها</h2>${rows || '<p>هنوز تراکنشی ثبت نشده است.</p>'}</div>`;
  const f = el('form', root);
  if (!f || !live) return;
  let key = crypto.randomUUID();
  f.oninput = () => {
    key = crypto.randomUUID();
    const v = digits(f.elements.amount.value).replace(/\D/g, '');
    f.elements.amount.value = v;
    el('#toman', root).textContent = v ? toman(v) : '';
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    const amount = digits(f.elements.amount.value);
    run(
      el('button', f),
      async () => {
        if (!/^[1-9]\d{0,15}$/.test(amount))
          throw new Error('مبلغ را به ریال وارد کنید.');
        const data = await api('topup', { key, amount });
        toBank(data.bankToken);
      },
      root,
    );
  };
}
const payment = {
  DIRECT: 'پرداخت مستقیم',
  WALLET: 'پرداخت از اعتبار',
  TOPUP: 'شارژ آنلاین',
};
const states = {
  PENDING: 'در انتظار پرداخت',
  CANCELLED: 'باطل شده',
  FAILED: 'ناموفق',
  PAID: 'پرداخت شد',
};
const bank = {
  review: 'نیازمند پیگیری',
  declined: 'رد درخواست',
  cancel_reported: 'انصراف در درگاه',
  erp_pending: 'در حال ثبت',
  verifying: 'در حال تأیید',
};
async function historyView(root, signal) {
  const rows = await api('orders', undefined, signal);
  if (signal.aborted) return;
  root.innerHTML = `<section class="panel box"><div class="bar"><h2>سوابق خرید و شارژ</h2><button class="outline" id="refresh">تازه‌سازی</button></div>
  ${feedback}${
    rows
      .map(
        (o) => `<div class="item">
   <div><b>${o.contract ? 'قرارداد ' + esc(o.contract.contractNumber) : esc(payment[o.kind])}</b><small>${day(o.createdAt)} · <bdi>${esc(o.username)}</bdi></small></div>
   <div>${o.contract ? payment[o.kind] : 'کد پیگیری'}<small>${o.contract ? 'کمیسیون ' + rial(o.commission) : '<bdi>' + esc(o.externalId.slice(-12)) + '</bdi>'}</small></div>
   <div>${money(o.amount)}</div>
   <span class="badge ${o.status === 'PAID' ? 'success' : ''}">${esc(bank[o.bankState] || states[o.status] || o.status)}</span>
  </div>`,
      )
      .join('') || '<p>هنوز خریدی ثبت نشده است.</p>'
  }</section>`;
  el('#refresh', root).onclick = () => display('history');
  if (rows.some((o) => ['erp_pending', 'verifying'].includes(o.bankState))) {
    const id = setTimeout(() => {
      if (!signal.aborted) run(null, () => historyView(root, signal), root);
    }, 5000);
    signal.addEventListener('abort', () => clearTimeout(id), { once: true });
  }
}
async function start() {
  try {
    me = await api('me');
    const orders = location.hash === '#orders';
    if (orders) history.replaceState(null, '', '/agency-sales');
    display(orders ? 'history' : 'ticket');
  } catch (error) {
    entrance();
    if (error.status !== 401) notice(error.message);
  }
}
if (activation) {
  api('invitation', { token: activation })
    .then(({ username }) => entrance('activate', '', username))
    .catch((error) => {
      entrance();
      notice(error.message);
    });
} else start();
