import { Duplex } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { deliveryFailure, reportHeader } from './delivery-report';
import { collectDeliveryReports } from './report-mailbox';

const tls = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock('node:tls', () => tls);
const account = {
  user: 'sender@example.test',
  from: 'sender@example.test',
  host: 'mx.example.test',
  password: 'synthetic',
};
const id = '00000000-0000-4000-8000-000000000001';
const recipient = 'broker@example.test';
const header = `Return-Path: <>
Delivered-To: sender@example.test
Return-path: <>
Auto-Submitted: auto-replied
References:
 <reservation-${id}@example.test>
X-Failed-Recipients: ${recipient}
Content-Type: multipart/report; report-type=delivery-status;
 boundary="eximdsn"
`;
const message = `${header}
--eximdsn
Content-type: text/plain

Original free text should not enter ERP.
--eximdsn
Content-type: message/delivery-status

Reporting-MTA: dns; mx.example.test

Action: failed
Final-Recipient: rfc822; ${recipient}
Status: 5.0.0
Remote-MTA: dns; mail.example.test
Diagnostic-Code: smtp; 550-5.7.26 unauthenticated
 untrusted content
--eximdsn
Content-type: text/rfc822-headers

From: sender@example.test
--eximdsn--`;
afterEach(() => tls.connect.mockReset());
it('extracts only correlation fields and a fixed reason from a dedicated host failure', () => {
  expect(deliveryFailure(message.replaceAll('\n', '\r\n'), account)).toEqual({
    id,
    recipient,
    reason: 'AUTHENTICATION',
  });
  expect(
    deliveryFailure(message.replace('5.7.26', '5.1.1'), account)?.reason,
  ).toBe('RECIPIENT');
  expect(
    deliveryFailure(message.replace('5.7.26', '5.2.0'), account)?.reason,
  ).toBe('OTHER');
  expect(reportHeader('Subject: hello', account)).toBeNull();
});
it.each([
  ['auto-replied', 'no'],
  ['Return-Path: <>', 'Return-Path: <external@example.test>'],
  ['Delivered-To: sender', 'Delivered-To: other'],
  ['@example.test>', '@different.test>'],
  ['X-Failed-Recipients: broker', 'X-Failed-Recipients: different'],
  ['failed', 'delayed'],
  ['5.0.0', '4.0.0'],
  ['report-type=delivery-status', 'report-type=feedback-report'],
  ['message/delivery-status', 'text/plain'],
  ['dns; mx.example.test', 'dns; elsewhere.example.test'],
  ['Final-Recipient: rfc822;', 'Original-Recipient: rfc822;'],
  ['Status: 5.0.0', 'Status: 5.0.0\nStatus: 4.0.0'],
])('rejects mismatched, forged or temporary report field %s', (from, to) => {
  expect(deliveryFailure(message.replace(from, to), account)).toBeNull();
});
it('does not process a truncated status section', () => {
  expect(
    deliveryFailure(
      message.split('--eximdsn\nContent-type: text/rfc822')[0]!,
      account,
    ),
  ).toBeNull();
});
function server(answers: Record<string, string>) {
  const commands: string[] = [];
  const socket = new Duplex({
    read() {},
    write(buf, _encoding, done) {
      const request = buf.toString().trimEnd();
      commands.push(request);
      const response = answers[request] ?? '-ERR unexpected';
      this.push(Buffer.from(response.replaceAll('\n', '\r\n') + '\r\n'));
      done();
    },
  });
  socket.push(Buffer.from('+OK connected\r\n'));
  tls.connect.mockReturnValue(socket);
  return { commands, socket };
}
it('uses verified POP3S and retrieves only headers for ordinary mail, skips cached IDs and never deletes', async () => {
  const { commands, socket } = server({
    'USER sender@example.test': '+OK',
    'PASS synthetic': '+OK',
    UIDL: '+OK\n1 known\n2 normal\n3 dsn\n.',
    'TOP 3 0': '+OK\n' + header + '\n.',
    'TOP 3 100': '+OK\n' + message + '\n.',
    'TOP 2 0': '+OK\nSubject: Private reply\n\n.',
    QUIT: '+OK',
  });
  const seen = new Set(['known', 'gone']);
  const result = await collectDeliveryReports(
    account,
    seen,
    new AbortController().signal,
  );
  expect(result).toEqual([
    { uid: 'dsn', report: { id, recipient, reason: 'AUTHENTICATION' } },
  ]);
  expect(tls.connect).toHaveBeenCalledWith({
    host: account.host,
    servername: account.host,
    port: 995,
    rejectUnauthorized: true,
    minVersion: 'TLSv1.2',
  });
  expect(commands).toEqual([
    'USER sender@example.test',
    'PASS synthetic',
    'UIDL',
    'TOP 3 0',
    'TOP 3 100',
    'TOP 2 0',
    'QUIT',
  ]);
  expect(seen).toEqual(new Set(['known', 'normal']));
  expect(socket.destroyed).toBe(true);
});
it('does not echo server errors or issue retrieval commands on auth failure', async () => {
  const { commands, socket } = server({
    'USER sender@example.test': '+OK',
    'PASS synthetic': '-ERR private detail',
  });
  await expect(
    collectDeliveryReports(account, new Set(), new AbortController().signal),
  ).rejects.toThrow(/^REPORT_COMMAND$/);
  expect(commands).toHaveLength(2);
  expect(socket.destroyed).toBe(true);
});
it('rejects malformed configuration before connecting', async () => {
  for (const changed of [
    { user: 'other@example.test' },
    { password: 'synthetic\r\nQUIT' },
  ]) {
    await expect(
      collectDeliveryReports(
        { ...account, ...changed },
        new Set(),
        new AbortController().signal,
      ),
    ).rejects.toThrow('REPORT_CONFIGURATION');
  }
  expect(tls.connect).not.toHaveBeenCalled();
});
