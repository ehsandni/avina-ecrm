/* Shared by the offline editor and the ERP. Keep files local and wait for a
   fresh tap before calling the iOS share sheet after a long canvas render. */
(() => {
  'use strict';
  if (typeof window === 'undefined') return;

  const host = window.frameElement?.hasAttribute('data-package-generator')
    ? window.parent
    : window;

  function available() {
    return Boolean(
      host.matchMedia?.('(max-width: 1023px), (pointer: coarse)')?.matches &&
      host.HTMLDialogElement?.prototype.showModal &&
      host.File &&
      host.URL?.createObjectURL,
    );
  }

  function open(items) {
    if (!items.length || !available()) return false;
    const doc = host.document;
    const en = doc.documentElement.lang === 'en';
    const files = items.map(
      ({ blob, name }) => new host.File([blob], name, { type: blob.type }),
    );
    const canShare = (list) => {
      try {
        return (
          typeof host.navigator.share === 'function' &&
          host.navigator.canShare?.({ files: list }) === true
        );
      } catch {
        return false;
      }
    };
    const previous = doc.querySelector('dialog[data-file-output][open]');
    previous?.close();
    // Keep focus inside a parent ERP modal when exporting a ticket or a voucher.
    const modals = doc.querySelectorAll(
      '[data-erp-dialog][data-state="open"],[data-erp-drawer][data-state="open"]',
    );
    const container = modals[modals.length - 1] || doc.body;
    const dialog = doc.createElement('dialog');
    dialog.setAttribute('data-file-output', '');
    dialog.setAttribute(
      'aria-label',
      en ? 'Save or share' : 'ذخیره یا اشتراک‌گذاری',
    );
    const add = (parent, tag, text, action) => {
      const node = doc.createElement(tag);
      if (text) node.textContent = text;
      if (action) {
        node.type = 'button';
        node.addEventListener('click', action);
      }
      parent.append(node);
      return node;
    };
    const header = add(dialog, 'div');
    const title = add(header, 'strong');
    title.setAttribute('aria-live', 'polite');
    add(header, 'button', en ? 'Close' : 'بستن', () => dialog.close());
    const preview = add(dialog, 'img');
    const filename = add(dialog, 'bdi');
    const note = add(dialog, 'small');
    note.setAttribute('role', 'status');
    let index = 0;
    let url = '';
    let sharing = false;
    const pager = add(dialog, 'div');
    const back = add(pager, 'button', en ? 'Previous' : 'قبلی', () =>
      show(index - 1),
    );
    const next = add(pager, 'button', en ? 'Next' : 'بعدی', () =>
      show(index + 1),
    );
    pager.hidden = files.length === 1;
    const actions = add(dialog, 'div');
    const save = add(actions, 'a', en ? 'Download' : 'دانلود');
    const share = add(actions, 'button', en ? 'Share' : 'اشتراک‌گذاری', () =>
      send([files[index]]),
    );
    const all = add(actions, 'button', en ? 'Share all' : 'اشتراک همه', () =>
      send(files),
    );
    all.hidden = files.length === 1 || !canShare(files);

    async function send(list) {
      if (sharing) return;
      sharing = true;
      try {
        await host.navigator.share({ files: list });
      } catch (error) {
        if (error?.name !== 'AbortError')
          note.textContent = en
            ? 'Sharing was unavailable. Use Download to save the file.'
            : 'اشتراک‌گذاری انجام نشد. برای ذخیرهٔ فایل، دانلود را بزنید.';
      } finally {
        sharing = false;
      }
    }

    function show(i) {
      if (i < 0 || i >= files.length) return;
      index = i;
      const file = files[index];
      const isImage = ['image/png', 'image/jpeg', 'image/webp'].includes(
        file.type,
      );
      if (url) host.URL.revokeObjectURL(url);
      url = host.URL.createObjectURL(file);
      title.textContent =
        files.length === 1
          ? en
            ? 'File ready'
            : 'خروجی آماده است'
          : en
            ? 'Page ' + (index + 1) + ' of ' + files.length
            : 'صفحهٔ ' +
              (index + 1).toLocaleString('fa-IR') +
              ' از ' +
              files.length.toLocaleString('fa-IR');
      preview.hidden = !isImage;
      if (isImage) {
        preview.src = url;
        preview.alt = file.name;
      }
      filename.textContent = file.name;
      note.textContent = isImage
        ? en
          ? 'Touch and hold the image to save it to Photos.'
          : 'برای ذخیره در عکس‌ها، انگشتتان را روی تصویر نگه دارید.'
        : '';
      back.disabled = index === 0;
      next.disabled = index === files.length - 1;
      save.download = file.name;
      save.href = url;
      share.hidden = !canShare([file]);
    }

    const close = () => dialog.close();
    const watcher =
      container === doc.body
        ? null
        : new host.MutationObserver(() => {
            if (!dialog.isConnected) dispose();
          });
    const dispose = () => {
      watcher?.disconnect();
      window.removeEventListener('pagehide', close);
      if (url) host.URL.revokeObjectURL(url);
      dialog.remove();
    };
    dialog.addEventListener('close', dispose, { once: true });
    window.addEventListener('pagehide', close, { once: true });
    try {
      container.append(dialog);
      show(0);
      dialog.showModal();
      watcher?.observe(doc.body, { childList: true });
      return true;
    } catch {
      dispose();
      return false;
    }
  }

  window.RubiMobileOutput = { available, open };
})();
