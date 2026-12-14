(() => {
  'use strict';
  const header = document.querySelector('.app-header');
  const views = document.createElement('nav');
  views.className = 'editor-views';
  const editor = document.createElement('button');
  const preview = document.createElement('button');
  editor.type = preview.type = 'button';
  views.append(editor, preview);
  header.append(views);

  function translate() {
    const english = document.documentElement.lang === 'en';
    views.setAttribute('aria-label', english ? 'Workspace' : 'محیط پکیج‌ساز');
    editor.textContent = english ? 'Edit' : 'ویرایش';
    preview.textContent = english ? 'Preview and export' : 'پیش‌نمایش و خروجی';
  }
  translate();
  new MutationObserver(translate).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });

  // Preserve the actual controls and the preview's measured width across tabs.
  function setPreview(active, reveal = true) {
    document.body.dataset.editorView = active ? 'preview' : 'edit';
    editor.setAttribute('aria-pressed', String(!active));
    preview.setAttribute('aria-pressed', String(active));
    if (reveal && window.matchMedia('(max-width: 680px)').matches) {
      window.scrollTo(0, 0);
      if (window.frameElement?.hasAttribute('data-package-generator'))
        window.frameElement.scrollIntoView({ block: 'nearest' });
    }
  }
  editor.addEventListener('click', () => setPreview(false));
  preview.addEventListener('click', () => setPreview(true));
  header.querySelector('.mode-tabs').addEventListener('click', (event) => {
    if (event.target.closest('button')) setPreview(false);
  });
  setPreview(false, false);
})();
