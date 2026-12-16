'use strict';

// The preview owns the selection. Each template keeps its own formatting in its editor model.
function createColumnEditor(pages, prefix = '') {
  const get = id => document.getElementById(prefix + id);
  const bar = get('columnBar'), picker = get('columnChoice'), font = get('columnFont');
  if (prefix) bar.querySelector('small').hidden = true;
  let source, active;

  function choose(key) {
    active = source?.items.find(item => item.key === key);
    picker.value = active?.key || '';
    for (const control of bar.querySelectorAll('input,button,select'))
      control.disabled = control !== picker && !active;
    for (const cell of pages.querySelectorAll('[data-column]'))
      cell.classList.toggle('column-selected', cell.dataset.column === active?.key);
    const style = active?.style || {};
    font.value = style.font || '';
    get('columnSize').value = style.size || '';
    get('columnColor').value = style.color || '#000000';
    get('columnAlign').value = style.align || '';
    for (const button of bar.querySelectorAll('[data-format]')) {
      const field = button.dataset.format;
      const pressed = field === 'weight' ? Number(style.weight) >= 600 : !!style[field];
      button.setAttribute('aria-pressed', String(pressed));
    }
  }

  function sync(next) {
    const key = next && source?.id === next.id ? active?.key : '';
    source = next;
    bar.hidden = !next?.items.length;
    if (bar.hidden) { active = null; return; }
    if (next.busy !== undefined) bar.disabled = next.busy;
    picker.replaceChildren(new Option('انتخاب ستون…', ''),
      ...next.items.map(item => new Option(item.label, item.key)));
    font.replaceChildren(new Option('پیش‌فرض', ''),
      ...Array.from((next.fonts || document.getElementById('sectionFont')).options).slice(1).map(option => new Option(option.text, option.value)));
    choose(key);
  }

  function change(patch) {
    if (!active || bar.disabled) return;
    source.update(active.key, patch);
  }

  picker.addEventListener('change', () => choose(picker.value));
  for (const event of ['focusin', 'click']) pages.addEventListener(event, e => {
    const cell = e.target.closest('[data-column]');
    if (cell && !bar.hidden && !bar.disabled) choose(cell.dataset.column);
  });
  get('columnSize').addEventListener('input', e => {
    if (e.target.value && e.target.validity.valid) change({ size: e.target.valueAsNumber });
  });
  get('columnSize').addEventListener('change', () => choose(picker.value));
  font.addEventListener('change', () => change({ font: font.value }));
  get('columnAlign').addEventListener('change', e => change({ align: e.target.value }));
  get('columnColor').addEventListener('input', e => change({ color: e.target.value }));
  get('columnReset').addEventListener('click', () => change(null));
  for (const button of bar.querySelectorAll('[data-format]')) button.addEventListener('click', () => {
    const field = button.dataset.format, on = button.getAttribute('aria-pressed') !== 'true';
    change({ [field]: field === 'weight' ? (on ? '700' : '400') : on });
  });

  function applyEmphasis(node, style) {
    if (style.weight) node.style.fontWeight = style.weight;
    if (style.italic) node.style.fontStyle = 'italic';
    if (style.underline) node.style.textDecoration = 'underline';
  }

  return { sync, applyEmphasis };
}

window.PackageColumns = createColumnEditor(document.getElementById('pages'));
