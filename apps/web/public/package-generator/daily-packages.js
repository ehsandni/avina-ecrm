'use strict';

window.PackageDailyPublisher = (() => {
  let enabled = false;
  const buttons = [];
  const pending = new Map();
  function requestId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    // LAN HTTP does not expose randomUUID; getRandomValues remains available.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  const sync = () => buttons.forEach(({ button, exportButton }) => {
    button.hidden = !enabled;
    button.disabled = exportButton.disabled || pending.size > 0;
  });
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin || event.source !== window.parent || window.parent === window) return;
    if (event.data?.type === 'rubi-daily-packages-enabled') { enabled = true; sync(); }
    if (event.data?.type !== 'rubi-daily-package-result') return;
    const item = pending.get(event.data.requestId);
    if (!item) return;
    pending.delete(event.data.requestId); clearTimeout(item.timer); sync();
    if (event.data.success === true) item.resolve();
    else item.reject(new Error(typeof event.data.message === 'string' ? event.data.message : 'ارسال پکیج انجام نشد.'));
  });
  return {
    register(id, action) {
      const exportButton = document.getElementById(id);
      if (!exportButton || window.parent === window) return;
      const actions = exportButton.closest('.actions');
      if (!actions) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'daily-output-actions';
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = 'ارسال به پکیج‌های روز';
      button.className = 'daily-package-publish'; button.hidden = true;
      actions.before(wrapper); wrapper.append(button, actions);
      buttons.push({ button, exportButton });
      new MutationObserver(sync).observe(exportButton, { attributes: true, attributeFilter: ['disabled'] });
      button.addEventListener('click', action); sync();
    },
    async publishPages(pages, title) {
      if (!pages.length) throw Error('ساخت تصویر ناموفق بود.');
      const asImage = bytes => new Blob([bytes], { type: 'image/png' });
      if (pages.length === 1) return this.publish(asImage(pages[0]), title);
      const first = await createImageBitmap(asImage(pages[0]));
      const { width, height } = first;
      first.close();
      const scale = Math.min(1, 8192 / (height * pages.length), 8192 / width);
      const canvas = document.createElement('canvas');
      const pageHeight = Math.max(1, Math.floor(height * scale));
      canvas.width = Math.max(1, Math.floor(width * scale));
      canvas.height = pageHeight * pages.length;
      try {
        const context = canvas.getContext('2d');
        for (const [index, bytes] of pages.entries()) {
          const image = await createImageBitmap(asImage(bytes));
          try {
            context.drawImage(image, 0, index * pageHeight, canvas.width, pageHeight);
          } finally {
            image.close();
          }
        }
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        return await this.publish(blob, title);
      } finally {
        canvas.width = canvas.height = 0;
      }
    },
    publish(blob, title) {
      if (!enabled || !(blob instanceof Blob) || blob.type !== 'image/png' || blob.size < 1 || blob.size > 25 * 1024 * 1024)
        return Promise.reject(new Error('خروجی پکیج برای ارسال معتبر نیست.'));
      return new Promise((resolve, reject) => {
        const id = requestId();
        const timer = setTimeout(() => {
          pending.delete(id); sync(); reject(new Error('مهلت ارسال پکیج پایان یافت؛ دوباره تلاش کنید.'));
        }, 300000);
        pending.set(id, { resolve, reject, timer }); sync();
        window.parent.postMessage({ type: 'rubi-daily-package-publish', requestId: id, title: String(title).slice(0, 200), blob }, window.location.origin);
      });
    },
  };
})();
