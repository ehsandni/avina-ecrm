import 'reflect-metadata';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReservationMailService } from './reservation-mail.service';
import { sealMail } from './reservation-note-mail';
import { collectDeliveryReports } from '../integrations/reservation-mail/report-mailbox';
vi.mock('../integrations/reservation-mail/report-mailbox', () => ({
  collectDeliveryReports: vi.fn(),
}));

const key = Buffer.alloc(32, 3);
const id = '00000000-0000-4000-8000-000000000001';
const from = 'sender@example.test';
const to = 'broker@example.test';
const report = {
  uid: 'opaque',
  report: { id, recipient: to, reason: 'AUTHENTICATION' as const },
};
const collect = vi.mocked(collectDeliveryReports);
beforeEach(() => {
  for (const [name, value] of Object.entries({
    RESERVATION_MAIL_ENABLED: 'true',
    RESERVATION_MAIL_BOUNCE_ENABLED: 'true',
    RESERVATION_MAIL_KEY_BASE64: key.toString('base64'),
    RESERVATION_MAIL_LEGAL_ENTITY_ID: 'company',
    RESERVATION_SMTP_HOST: 'mx.example.test',
    RESERVATION_SMTP_USER: from,
    RESERVATION_SMTP_PASSWORD: 'synthetic',
    RESERVATION_SMTP_TLS: 'implicit',
    RESERVATION_SMTP_PORT: '465',
    RESERVATION_MAIL_FROM: from,
    RESERVATION_MAIL_FROM_NAME: 'Synthetic',
    RESERVATION_MAIL_REPLY_TO: from,
  }))
    vi.stubEnv(name, value);
  collect.mockResolvedValue([report]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
function fixture(original = {}, status = 'ACCEPTED') {
  const row = {
    id,
    actorUserId: 'staff',
    status,
    envelope: sealMail(
      { id, from, to, legalEntityId: 'company', ...original },
      key,
      id,
    ),
  };
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockResolvedValue([{ contractNumber: 'TEST' }]),
  };
  const client = {
    $queryRaw: vi.fn().mockResolvedValueOnce([{ id }]).mockResolvedValue([row]),
    $transaction: vi.fn(async (fn: (ctx: typeof tx) => Promise<void>) =>
      fn(tx),
    ),
  };
  const notices = { createWithinTransaction: vi.fn() };
  const service = new ReservationMailService(
    { client } as never,
    {} as never,
    {} as never,
    notices as never,
  );
  return { service, client, notices, tx };
}
it('maps a matched permanent report to a terminal failure with one safe notification and no retry', async () => {
  const { service, client, tx, notices } = fixture();
  await service.checkDeliveryReports();
  expect(client.$transaction).toHaveBeenCalledOnce();
  const sql = tx.$executeRaw.mock.calls[0]![0];
  expect(sql.values).toEqual([id]);
  expect(sql.strings.join('')).toContain('"status"=\'FAILED\'');
  expect(sql.strings.join('')).toContain("IN ('ACCEPTED','UNKNOWN')");
  expect(notices.createWithinTransaction).toHaveBeenCalledWith(
    tx,
    expect.objectContaining({
      recipientUserIds: ['staff'],
      entityId: id,
      title: expect.stringContaining('برگشت'),
      message: expect.stringContaining('اعتبار دامنه'),
    }),
  );
  expect(
    JSON.stringify(notices.createWithinTransaction.mock.calls),
  ).not.toContain(to);
  expect(collect.mock.calls[0]![1].has('opaque')).toBe(true);
  tx.$executeRaw.mockResolvedValue(0);
  await service.checkDeliveryReports();
  expect(notices.createWithinTransaction).toHaveBeenCalledOnce();
});
it('does not inspect a mailbox if no mail was submitted, disabled or shut down', async () => {
  const { service, client } = fixture();
  client.$queryRaw.mockReset().mockResolvedValue([]);
  await service.checkDeliveryReports();
  vi.stubEnv('RESERVATION_MAIL_BOUNCE_ENABLED', 'false');
  await service.checkDeliveryReports();
  vi.stubEnv('RESERVATION_MAIL_BOUNCE_ENABLED', 'true');
  vi.stubEnv('RESERVATION_MAIL_ENABLED', 'false');
  await service.checkDeliveryReports();
  vi.stubEnv('RESERVATION_MAIL_ENABLED', 'true');
  service.onModuleDestroy();
  await service.checkDeliveryReports();
  expect(client.$queryRaw).toHaveBeenCalledOnce();
  expect(collect).not.toHaveBeenCalled();
});
it('rejects recipient, identity, sender and company mismatches without updating a row', async () => {
  for (const original of [
    { to: 'other@example.test' },
    { id: 'other' },
    { from: 'other@example.test' },
    { legalEntityId: 'other' },
  ]) {
    const { service, client } = fixture(original);
    await service.checkDeliveryReports();
    expect(client.$transaction).not.toHaveBeenCalled();
  }
});
it('keeps a report pending until the SMTP submission completes', async () => {
  const { service, client } = fixture({}, 'SENDING');
  await service.checkDeliveryReports();
  expect(client.$transaction).not.toHaveBeenCalled();
  expect(collect.mock.calls[0]![1].has('opaque')).toBe(false);
});

it('reconciles an uncertain submission once and gives the sender actionable feedback for an invalid address', async () => {
  const { service, notices } = fixture({}, 'UNKNOWN');
  collect.mockResolvedValueOnce([
    { uid: 'unknown', report: { ...report.report, reason: 'RECIPIENT' } },
  ]);
  await service.checkDeliveryReports();
  expect(notices.createWithinTransaction).toHaveBeenCalledOnce();
  const [, event] = notices.createWithinTransaction.mock.calls[0]!;
  expect(event.message).toContain('نشانی گیرنده یافت نشد');
  expect(event.message).not.toContain(to);
});
it('runs at most one report check and stops the active mailbox read on shutdown', async () => {
  const { service, client } = fixture();
  let started!: () => void;
  const reading = new Promise<void>((ready) => {
    started = ready;
  });
  collect.mockImplementationOnce(async (_account, _seen, signal) => {
    started();
    return new Promise((resolve) =>
      signal.addEventListener('abort', () => resolve([report]), { once: true }),
    );
  });
  const first = service.checkDeliveryReports();
  await reading;
  await service.checkDeliveryReports();
  expect(collect).toHaveBeenCalledOnce();
  service.onModuleDestroy();
  await first;
  expect(collect.mock.calls[0]![2].aborted).toBe(true);
  expect(client.$transaction).not.toHaveBeenCalled();
});
it('does not recreate historical receipts for a missing outbox record', async () => {
  const { service, client, notices } = fixture();
  client.$queryRaw.mockResolvedValue([]);
  await service.checkDeliveryReports();
  expect(collect).toHaveBeenCalledOnce();
  expect(collect.mock.calls[0]![1].has('opaque')).toBe(true);
  expect(client.$transaction).not.toHaveBeenCalled();
  expect(notices.createWithinTransaction).not.toHaveBeenCalled();
});
