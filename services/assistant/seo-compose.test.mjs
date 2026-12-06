import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAssistantServer } from './server.mjs';
import { groqConfigurations } from './groq-runtime.mjs';
import { seoComposer, seoInput } from './seo-compose.mjs';

const token = 'isolated-test-only'.padEnd(40, 'x');
const url = 'https://jahanbastan.ir/tours/';
const base = {
  site: 'jahan-bastan',
  message: 'یک پیش‌نویس بنویس.',
  context: [
    {
      resourceId: 'article:10',
      url,
      data: { title: 'راهنمای سفر', secret: 'private-test-field' },
    },
  ],
};
const draft = {
  action: 'compose',
  reply: 'پیش‌نویس آماده است.',
  title: 'راهنمای سفر',
  summary: 'راهنمای برنامه‌ریزی گام‌به‌گام سفر.',
  slug: 'travel-guide',
  body: 'برای مقایسه از [تورهای جاری](/tours/) استفاده کنید.',
  metaTitle: 'راهنمای سفر',
  metaDescription: 'راهنمای مقایسه و برنامه‌ریزی سفر.',
  sources: [url],
  targetResourceId: 'article:10',
};

function model(reply, inspect = () => {}) {
  return seoComposer(token, {
    async fetch(dest, init) {
      inspect(dest, init);
      return Response.json({
        choices: [
          {
            finish_reason: 'stop',
            message: { content: JSON.stringify(reply) },
          },
        ],
      });
    },
  });
}
test('SEO configuration requires the same Germany relay; ordinary assistant operation is opt-in', () => {
  assert.throws(
    () => groqConfigurations({ SEO_MODEL_TOKEN: token }),
    /GERMANY_PROXY/,
  );
  assert.equal(groqConfigurations({}).seo, undefined);
});

test('SEO model response can select only provided links and record identifiers', async () => {
  const cleaned = seoInput(base);
  assert.equal(JSON.stringify(cleaned).includes('private-test-field'), false);
  for (const patch of [
    { sources: ['https://ghestiroo.ir/tours/'] },
    { targetResourceId: 'article:999' },
    { slug: 'bad link' },
    { kind: 'guide' },
    { body: 'این [مقصد](/not-in-catalog/) در منابع نیست.' },
  ]) {
    await assert.rejects(
      () => model({ ...draft, ...patch }).compose(cleaned),
      /INVALID_SEO_DRAFT/,
    );
  }
  assert.throws(
    () => seoInput({ ...base, site: 'bogus' }),
    /INVALID_SEO_MESSAGE/,
  );
});

test('Niyayesh can request a new travel guide', async () => {
  const input = seoInput({ site: 'nss', message: 'یک راهنمای سفر بنویس.' });
  const guide = {
    ...draft,
    kind: 'guide',
    body: 'برای مقایسه برنامه‌های سفر از راهنمای زیر استفاده کنید.',
    sources: [],
    targetResourceId: undefined,
  };
  assert.equal((await model(guide).compose(input)).kind, 'guide');
  await assert.rejects(
    () => model({ ...guide, kind: 'tour' }).compose(input),
    /INVALID_SEO_DRAFT/,
  );
});

test('authenticated SEO route renders a real draft-shaped response without accessing ERP write tools', async (t) => {
  let calls = 0;
  const server = createAssistantServer({
    erpBaseUrl: 'http://127.0.0.1:4000/api/v1',
    audit: () => {},
    fetcher: () => {
      throw new Error('ERP must not be used by SEO model');
    },
    seo: model(draft, (dest, init) => {
      ++calls;
      assert.equal(dest, 'https://api.groq.com/openai/v1/chat/completions');
      assert.equal(init.redirect, 'error');
      assert.equal(init.body.includes(token), false);
      assert.equal(init.body.includes('private-test-field'), false);
    }),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const endpoint =
    'http://127.0.0.1:' + server.address().port + '/internal/seo/compose';
  const post = (body, value = token) =>
    fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + value,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  assert.equal((await post(base, 'bad')).status, 401);
  assert.equal((await post({ ...base, site: 'other' })).status, 400);
  const response = await post(base);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), draft);
  const large = {
    ...base,
    context: Array.from({ length: 35 }, () => ({
      ...base.context[0],
      data: { title: 'راهنما', summary: 'م'.repeat(1000) },
    })),
  };
  assert(Buffer.byteLength(JSON.stringify(large)) > 65536);
  assert.equal((await post(large)).status, 200);
  assert.equal(calls, 2);
});
import { evidenceFor, travelSearch } from './seo-research.mjs';

const quote =
  'This is a verifiable excerpt from the official visitor information.';
const researchPages = [
  'https://whc.unesco.org/en/list/1',
  'https://www.japan.travel/en/guide',
  'https://unesco.org.example.net/fake',
].map((url) => ({
  url,
  title: 'Visitor information',
  raw_content: quote.repeat(3),
}));

for (const site of ['nss', 'ghestiroo', 'jahan-bastan']) {
  test(
    site + ' researches a new topic, follows up and prepares a cited draft',
    async () => {
      const queries = [];
      const search = travelSearch('sample', async (_, init) => {
        queries.push(JSON.parse(init.body).query);
        return Response.json({
          results:
            queries.length === 1
              ? researchPages.slice(0, 1)
              : researchPages.slice(1),
        });
      });
      const steps = [
        { query: 'heritage site' },
        { query: 'official visitor guidance' },
        { ready: true },
        {
          ...draft,
          body: 'راهنمای بازدید از این مقصد [1]. اطلاعات تکمیلی برای مسافران [2].',
          sources: [],
          targetResourceId: undefined,
          evidence: [
            { id: 1, quote },
            { id: 2, quote },
          ],
        },
      ];
      const agent = seoComposer(
        token,
        {
          fetch: async () =>
            Response.json({
              choices: [
                {
                  finish_reason: 'stop',
                  message: { content: JSON.stringify(steps.shift()) },
                },
              ],
            }),
        },
        search,
      );
      const result = await agent.compose(
        seoInput({ site, message: 'موضوع تازه', research: true }),
      );
      assert.equal(result.action, 'compose');
      assert.deepEqual(
        result.researchSources.map((p) => p.publisher),
        ['unesco.org', 'japan.travel'],
      );
      assert.equal(queries.length, 2);
      assert.equal(result.researchSources[0].quote, quote);
    },
  );
}
test('research rejects invented quotations and unreachable provider configuration', async () => {
  assert.equal(
    evidenceFor({ body: '[1]', evidence: [{ id: 1, quote }] }, [
      { id: 1, passage: 'other text' },
    ]),
    null,
  );
  await assert.rejects(
    travelSearch('')('topic'),
    /SEO_RESEARCH_NOT_CONFIGURED/,
  );
});
test('one publisher cannot produce a reviewable article even with several results', async () => {
  let count = 0;
  const agent = seoComposer(
    token,
    {
      fetch: async () =>
        Response.json({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({ query: 'niche topic ' + ++count }),
              },
            },
          ],
        }),
    },
    async () => [
      {
        url: 'https://www.japan.travel/en/' + count,
        publisher: 'japan.travel',
        passage: quote,
      },
    ],
  );
  const result = await agent.compose(
    seoInput({ site: 'nss', message: 'موضوع تازه', research: true }),
  );
  assert.equal(count, 3);
  assert.equal(result.action, 'reply');
  assert.equal(result.body, undefined);
});

test('Rubi runs a scoped, structured editorial playbook without tools', async () => {
  const input = {
    mode: 'playbook',
    site: 'nss',
    kind: 'outreach',
    instructions: ['Use the supplied prospect for a private outreach draft.'],
    evidence: { site: 'nss', results: [] },
  };
  const expected = {
    rows: [{ title: 'پیشنهاد', detail: 'پیش‌نویس', url: '', target: '' }],
  };
  const runner = model(expected, (dest, init) => {
    assert.equal(new URL(dest).hostname, 'api.groq.com');
    const req = JSON.parse(init.body);
    assert.equal(req.model, 'openai/gpt-oss-120b');
    assert.equal(req.tools, undefined);
    const row = req.response_format.json_schema.schema.properties.rows.items;
    assert.deepEqual(row.properties.url.enum, ['']);
    assert.deepEqual(
      JSON.parse(req.messages[1].content).workflow,
      input.instructions,
    );
  });
  const result = await runner.compose(seoInput(input));
  assert.deepEqual(result.value, expected);
  assert.throws(() => seoInput({ ...input, evidence: { site: 'ghestiroo' } }));
  await assert.rejects(() => model({ rows: [{}] }).compose(seoInput(input)));
});

test('sourced playbook preserves verified excerpts and emits only chosen brand links', async () => {
  const { groundedArticle } = await import('./seo-playbook.mjs');
  const data = {
    site: 'nss',
    instructions: ['Write a sourced private draft'],
    evidence: {
      topic: 'خواندن خدمات تور',
      context: [
        {
          title: 'راهنمای تور',
          url: 'https://niyayeshseir.ir/tours',
          state: 'published',
        },
      ],
      pages: [
        {
          id: 1,
          title: 'پکیج',
          publisher: 'niyayeshseir.ir',
          passage: 'مدت اقامت در این برنامه هفت شب است.',
        },
        {
          id: 2,
          title: 'Package detail',
          publisher: 'europa.eu',
          passage: 'The description gives the number of nights.',
        },
      ],
    },
  };
  const submit = async () => ({
    action: 'compose',
    title: 'راهنما',
    slug: 'tour-guide',
    summary: 'جزئیات خدمات درج شده در بسته',
    metaTitle: 'راهنمای تور',
    metaDescription: 'شیوه بررسی خدمات در بسته سفر',
    sections: [
      { reference: 1, text: 'در این نمونه، مسافر هفت شب در هتل اقامت دارد.' },
      {
        reference: 2,
        text: 'مسافر می‌تواند تعداد شب‌های نوشته شده در بسته را بخواند.',
      },
    ],
    related: [1],
  });
  const result = await groundedArticle(data, submit);
  assert.deepEqual(result.evidence, [
    { id: 1, quote: data.evidence.pages[0].passage },
    { id: 2, quote: data.evidence.pages[1].passage },
  ]);
  assert.deepEqual(result.sources, ['https://niyayeshseir.ir/tours']);
  assert.match(result.body, /\[2\]/);
  assert.equal(
    (
      await groundedArticle(data, async () => ({
        ...(await submit()),
        sections: [{ text: 'متن بدون مدرک قابل بررسی', reference: 50 }],
      }))
    ).action,
    'reply',
  );
});
