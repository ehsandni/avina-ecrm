import assert from 'node:assert/strict';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { squirrel } from './local-tools.mjs';

test(
  'multi-page scanner reports use the bounded file export',
  {
    skip: process.platform === 'win32' && 'POSIX executable fixture',
  },
  async (t) => {
    const assets = await mkdtemp(path.join(os.tmpdir(), 'squirrel-fixture-'));
    const previous = process.env.SEO_TOOL_ASSETS;
    t.after(async () => {
      if (previous === undefined) delete process.env.SEO_TOOL_ASSETS;
      else process.env.SEO_TOOL_ASSETS = previous;
      await rm(assets, { recursive: true, force: true });
    });
    process.env.SEO_TOOL_ASSETS = assets;
    await writeFile(
      path.join(assets, 'squirrel'),
      `#!/usr/bin/env node
const fs = require('node:fs');
const outputFlag = process.argv.indexOf('--output');
if (outputFlag !== -1) {
  const pages = process.argv[process.argv.indexOf('--max-pages') + 1];
  const report = { status: 'completed', cwd: process.cwd(), detail: 'x'.repeat(280000) };
  fs.writeFileSync(process.argv[outputFlag + 1], pages === '1' ? Buffer.alloc(12 * 1024 * 1024 + 1) : JSON.stringify(report));
}
process.stdout.write('{"status":"completed","detail":"');
process.exitCode = 1;
`,
      { mode: 0o700 },
    );

    const url = 'https://niyayeshseir.ir/';
    const report = await squirrel(url, 20, AbortSignal.timeout(10000));
    assert.equal(report.status, 'completed');
    assert.equal(report.detail.length, 280000);
    await assert.rejects(access(report.cwd), { code: 'ENOENT' });
    await assert.rejects(
      squirrel(url, 1, AbortSignal.timeout(10000)),
      /RESPONSE_TOO_LARGE/,
    );
  },
);
