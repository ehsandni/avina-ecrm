import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gateway } from './server.mjs';

test('consent binds PKCE, brand, current rights and submit/status to a single grant', async (t) => {
  const origin = 'https://avinaofficial.ir',
    prefix = '/seo-connect',
    site = 'jahan-bastan';
  const resource = origin + prefix + '/mcp/' + site,
    cookie = 'nora_access=fixture';
  const job = '36eb54bf-2453-493c-91df-a2da690e88af';
  let active = true;
  let submission;
  const server = gateway(async (url, init) => {
    assert.equal(init.headers.cookie, cookie);
    if (url.endsWith('/sites'))
      return Response.json({
        data: {
          sites: active ? [{ site, capabilities: ['read', 'draft'] }] : [],
        },
      });
    if (url.endsWith('/editorial-context?offset=0'))
      return Response.json({ data: { site, items: [], nextOffset: null } });
    if (url.endsWith('/editorial-drafts')) {
      submission = JSON.parse(init.body);
      return Response.json({ data: { id: job } });
    }
    if (url.endsWith('/jobs')) {
      assert.equal(JSON.parse(init.body).action, 'compose');
      return Response.json({ data: { id: job } });
    }
    assert.ok(url.endsWith('/mcp'));
    return Response.json({ data: { result: { content: [] } } });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const verifier = 'v'.repeat(50),
    uri = 'http://127.0.0.1:49175/callback/per-login-id';
  const q = new URLSearchParams({
    resource,
    scope: 'seo.read seo.draft',
    client_id: 'avina-codex',
    response_type: 'code',
    redirect_uri: uri,
    state: 'state',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  const auth = () =>
    fetch(base + prefix + '/authorize?' + q, { headers: { cookie } });
  const meta = await fetch(
    base + '/.well-known/oauth-protected-resource' + prefix + '/mcp/' + site,
  );
  assert.equal((await meta.json()).resource, resource);
  q.set('redirect_uri', 'https://invalid.example/callback');
  assert.equal((await auth()).status, 400);
  q.set('redirect_uri', uri);
  async function code() {
    const csrf = /name="csrf" value="([^"]+)"/.exec(
      await (await auth()).text(),
    )[1];
    const consent = (o) =>
      fetch(base + prefix + '/consent', {
        method: 'POST',
        headers: { cookie, origin: o },
        body: new URLSearchParams({ csrf, choice: 'allow' }),
        redirect: 'manual',
      });
    assert.equal((await consent('https://invalid.example')).status, 403);
    const redirect = await consent(origin);
    assert.equal(redirect.status, 303);
    return new URL(redirect.headers.get('location')).searchParams.get('code');
  }
  const token = (c, v) =>
    fetch(base + prefix + '/token', {
      method: 'POST',
      body: new URLSearchParams({
        client_id: 'avina-codex',
        redirect_uri: uri,
        grant_type: 'authorization_code',
        resource,
        code: c,
        code_verifier: v,
      }),
    });
  assert.equal((await token(await code(), 'wrong')).status, 400);
  const c = await code();
  const access = (await (await token(c, verifier)).json()).access_token;
  assert.ok(access);
  assert.equal((await token(c, verifier)).status, 400);
  const call = (method, params = {}, brand = site) =>
    fetch(base + prefix + '/mcp/' + brand, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + access },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
  assert.equal((await call('tools/list', {}, 'nss')).status, 401);
  assert.deepEqual(
    (await (await call('tools/list')).json()).result.tools.map((t) => t.name),
    ['seo_site_context', 'seo_save_draft', 'seo_compose', 'seo_job_status'],
  );
  const tool = async (name, args) =>
    (await call('tools/call', { name, arguments: args })).json();
  assert.ok((await tool('seo_publish', {})).error);
  assert.ok((await tool('seo_job_status', { id: job })).error);
  assert.equal(
    JSON.parse((await tool('seo_site_context', {})).result.content[0].text)
      .site,
    site,
  );
  const article = {
    title: 'عنوان',
    body: 'متن اصلی با  دو فاصله',
    sources: [{ url: 'https://example.org/a' }],
  };
  assert.equal(
    JSON.parse((await tool('seo_save_draft', article)).result.content[0].text)
      .id,
    job,
  );
  assert.deepEqual(submission, { article });
  assert.ok(
    (await tool('seo_compose', { requestId: job, message: 'موضوع' })).result,
  );
  assert.ok((await tool('seo_job_status', { id: job })).result);
  active = false;
  assert.equal((await call('tools/list')).status, 403);
});
