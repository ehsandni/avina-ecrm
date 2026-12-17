import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

/** Use the Master Data owner API: never fabricate reference IDs in Sales. */
export const salesAcquaintanceSources = [
  { name: 'نامشخص', englishName: 'Unspecified', aliases: ['نامشخص'] },
  {
    name: 'اینستاگرام',
    englishName: 'Instagram',
    aliases: ['اینستاگرام', 'instagram'],
  },
  { name: 'گوگل', englishName: 'Google', aliases: ['گوگل', 'google'] },
  {
    name: 'سایت',
    englishName: 'Website',
    aliases: ['سایت', 'وب‌سایت', 'website'],
  },
  { name: 'تلگرام', englishName: 'Telegram', aliases: ['تلگرام', 'telegram'] },
  {
    name: 'معرفی دوستان',
    englishName: 'Friend referral',
    aliases: ['معرفی دوستان', 'معرفی دوستان و آشنایان'],
  },
  {
    name: 'سرویس پیامک',
    englishName: 'SMS',
    aliases: ['SMS', 'پیامک', 'سرویس پیامک'],
  },
  { name: 'آژانس', englishName: 'Agency', aliases: ['آژانس', 'agency'] },
  { name: 'سایر', englishName: 'Other', aliases: ['سایر', 'other'] },
];
const normalize = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .replaceAll('ي', 'ی')
    .replaceAll('ك', 'ک')
    .replace(/[\s\u200c]+/g, '')
    .toLowerCase();
export function planSalesAcquaintanceSources(records) {
  return salesAcquaintanceSources.map((source) => {
    const aliases = source.aliases.map(normalize);
    const existing = records.find((row) =>
      [row.name, row.englishName].some((name) =>
        aliases.includes(normalize(name)),
      ),
    );
    return {
      ...source,
      action: !existing
        ? 'create'
        : existing.status === 'active'
          ? 'keep'
          : 'inactive',
      existingId: existing?.id ?? null,
    };
  });
}
async function main() {
  const args = process.argv.slice(2);
  const value = (flag) => args[args.indexOf(flag) + 1];
  if (!args.includes('--base') || !args.includes('--cookie-file'))
    throw new Error(
      'Required: --base API_URL --cookie-file PRIVATE_FILE [--apply]',
    );
  const base = new URL(value('--base').replace(/\/$/, '') + '/');
  if (!['localhost', '127.0.0.1'].includes(base.hostname))
    throw new Error('This preview command only accepts a loopback API.');
  const cookie = (await readFile(value('--cookie-file'), 'utf8')).trim();
  const request = async (path, body) => {
    const result = await fetch(new URL(path, base), {
      method: body ? 'POST' : 'GET',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!result.ok)
      throw new Error(
        `Master Data request failed (${result.status}); no other records are changed.`,
      );
    return result.json();
  };
  const records = [];
  for (let page = 1; ; page++) {
    const response = await request(
      `master-data/acquaintance-methods?search=&status=all&sortBy=name&sortDirection=asc&page=${page}&pageSize=100`,
    );
    records.push(...response.data);
    if (records.length >= response.meta.total) break;
    if (!response.data.length)
      throw new Error('Incomplete Master Data directory.');
  }
  const plan = planSalesAcquaintanceSources(records);
  for (const source of plan) {
    if (args.includes('--apply') && source.action === 'create')
      await request('master-data/acquaintance-methods', {
        values: { name: source.name, englishName: source.englishName },
      });
    console.log(`${source.action}: ${source.name}`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
