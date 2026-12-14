import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ContractPreviewFrame } from './contract-preview-frame';

it('keeps the original print HTML inside a sandboxed, labelled frame', () => {
  const page = '<h1>عنوان قرارداد</h1>';
  const html = renderToStaticMarkup(
    <ContractPreviewFrame
      title="نمونه"
      html={page}
      className="contract-frame"
    />,
  );

  expect(html).toContain('title="نمونه"');
  expect(html).toContain('sandbox="allow-same-origin allow-modals"');
  expect(html).toContain('srcDoc="&lt;h1&gt;عنوان قرارداد&lt;/h1&gt;"');
  expect(html).not.toContain('allow-scripts');
  expect(html).not.toContain(page);
});
