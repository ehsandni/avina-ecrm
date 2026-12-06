import test from 'node:test';
import assert from 'node:assert/strict';
import { editorialReferences } from './editorial-references.mjs';

test('reads public sources for this brand and retains independent publisher names', async () => {
  const local = 'https://ghestiroo.ir/installments';
  const official = 'https://www.consumerfinance.gov/ask-cfpb/fees-en-2120/';
  const denied = [
    'https://niyayeshseir.ir/tours/vietnam',
    'https://ghestiroo.ir/account',
    local + '?private=yes',
  ];
  const fetcher = async (url, opts) => {
    assert.ok([local, official].includes(url));
    assert.equal(opts.redirect, 'error');
    return new Response(
      '<title>Title</title><main><p>' +
        'Real visible material. '.repeat(9) +
        '</p><script>hidden</script></main>',
      { headers: { 'content-type': 'text/html' } },
    );
  };
  const rows = await editorialReferences(
    'ghestiroo',
    [local, official, ...denied, local].join(' '),
    undefined,
    fetcher,
  );
  assert.deepEqual(
    rows.map((x) => x.url),
    [local, official],
  );
  assert.deepEqual(
    rows.map((x) => x.publisher),
    ['ghestiroo.ir', 'consumerfinance.gov'],
  );
  assert.ok(!rows[0].passage.includes('hidden'));
});

test('uses the rendered tour content after a short streaming placeholder', async () => {
  const page = 'https://jahanbastan.ir/tours/kualalampur-u-pnang/';
  const get = async () =>
    new Response(
      '<title>Title</title><main>Loading</main><section><h1>Tour</h1><p>' +
        'Seven nights in two cities. '.repeat(7) +
        '</p></section>',
      { headers: { 'content-type': 'text/html' } },
    );
  const result = await editorialReferences(
    'jahan-bastan',
    page,
    undefined,
    get,
  );
  assert.match(result[0].passage, /Seven nights/);
});
