import type { MailConfiguration } from './smtp';

export type DeliveryFailure = {
  id: string;
  recipient: string;
  reason: 'AUTHENTICATION' | 'RECIPIENT' | 'OTHER';
};

type Account = Pick<MailConfiguration, 'host' | 'from'>;

// Parse only the fields used for correlation. Never surface the untrusted MIME
// text, diagnostic or address in logs, notifications or the browser.
function fields(block: string) {
  const values = new Map<string, string>();
  for (const line of block.replace(/\n[ \t]+/g, ' ').split('\n')) {
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const name = line.slice(0, colon).toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (values.has(name) && values.get(name) !== value) values.set(name, '');
    else values.set(name, value);
  }
  return (key: string) => values.get(key) ?? '';
}

/** The dedicated host emits Exim RFC 3464 reports for this one envelope recipient. */
export function reportHeader(header: string, account: Account) {
  const get = fields(header.replaceAll('\r\n', '\n').split('\n\n', 1)[0]!);
  const type = get('content-type');
  const boundary = /(?:^|;)\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type);
  const separator = boundary?.[1] ?? boundary?.[2];
  const ref =
    /^<reservation-([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})@([^>]+)>$/i.exec(
      get('references'),
    );
  if (
    !ref ||
    ref[2]?.toLowerCase() !== account.from.split('@')[1]?.toLowerCase() ||
    get('return-path') !== '<>' ||
    get('auto-submitted').toLowerCase() !== 'auto-replied' ||
    get('delivered-to').toLowerCase() !== account.from.toLowerCase() ||
    !/^multipart\/report\s*;/i.test(type) ||
    !/;\s*report-type="?delivery-status"?(?:\s*;|$)/i.test(type) ||
    !separator ||
    separator.length > 70 ||
    !get('x-failed-recipients')
  )
    return null;
  return {
    id: ref[1]!.toLowerCase(),
    recipient: get('x-failed-recipients'),
    separator,
  };
}

export function deliveryFailure(
  message: string,
  account: Account,
): DeliveryFailure | null {
  const text = message.replaceAll('\r\n', '\n');
  const header = reportHeader(text, account);
  if (!header) return null;
  // Match a complete, separate machine-readable part. Do not interpret quoted
  // messages, human explanations, delay warnings or partial TOP responses.
  const parts = text.split('\n--' + header.separator);
  const section = parts[2];
  if (!section || !parts[3] || !section.startsWith('\n')) return null;
  const blocks = section.trim().split('\n\n');
  if (
    blocks.length !== 3 ||
    fields(blocks[0]!)('content-type').toLowerCase() !==
      'message/delivery-status'
  )
    return null;
  const server = fields(blocks[1]!)('reporting-mta').replace(/^dns;\s*/i, '');
  const get = fields(blocks[2]!);
  const address = /^rfc822;\s*(\S+@\S+)$/i.exec(get('final-recipient'))?.[1];
  const status = get('status');
  if (
    server.toLowerCase() !== account.host.toLowerCase() ||
    get('action').toLowerCase() !== 'failed' ||
    !/^5\.\d{1,3}\.\d{1,3}$/.test(status) ||
    !address ||
    address !== header.recipient
  )
    return null;
  const code = status + ' ' + get('diagnostic-code');
  const reason = /\b5\.7\.26\b/.test(code)
    ? 'AUTHENTICATION'
    : /\b5\.1\.1\b/.test(code)
      ? 'RECIPIENT'
      : 'OTHER';
  return { id: header.id, recipient: address, reason };
}
