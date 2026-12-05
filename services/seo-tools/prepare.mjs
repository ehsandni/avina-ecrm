import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, mkdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Transform, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const here = path.dirname(fileURLToPath(import.meta.url));
const pins = JSON.parse(
  await readFile(path.join(here, 'upstreams.json'), 'utf8'),
);
const output = path.resolve(
  process.env.SEO_TOOL_ASSETS || path.join(here, '.assets'),
);

async function install(url, dest, digest, executable = false) {
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.' + randomUUID() + '.tmp';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(240000) });
    if (!response.ok || !response.body)
      throw new Error('Download failed, HTTP ' + response.status);
    const hash = createHash('sha256');
    const checksum = new Transform({
      transform(chunk, _encoding, done) {
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(response.body),
      checksum,
      createWriteStream(tmp, { flags: 'wx' }),
    );
    if (hash.digest('hex') !== digest)
      throw new Error('Unexpected checksum: ' + dest);
    if (executable) await chmod(tmp, 0o755);
    await rename(tmp, dest);
  } finally {
    await rm(tmp, { force: true });
  }
}

for (const [name, source] of Object.entries(pins)) {
  if (!source.files) continue;
  for (const [file, digest] of Object.entries(source.files)) {
    const url =
      'https://raw.githubusercontent.com/' +
      source.repository +
      '/' +
      source.revision +
      '/' +
      file;
    await install(url, path.join(output, name, file), digest);
  }
}
if (!process.argv.includes('--skills-only')) {
  const platform =
    process.platform === 'win32'
      ? 'windows-' + process.arch + '.exe'
      : process.platform + '-' + process.arch;
  const digest = pins.squirrel.sha256[platform];
  if (!digest)
    throw new Error('Unsupported SquirrelScan platform: ' + platform);
  const release = pins.squirrel.release;
  const url =
    'https://github.com/' +
    pins.squirrel.repository +
    '/releases/download/v' +
    release +
    '/squirrel-' +
    release +
    '-' +
    platform;
  await install(
    url,
    path.join(
      output,
      process.platform === 'win32' ? 'squirrel.exe' : 'squirrel',
    ),
    digest,
    true,
  );
}
console.log('Verified SEO assets installed in ' + output);
