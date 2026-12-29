import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HrLeaveBank, WorkbenchPolicyView } from '@nora/contracts';
import {
  BankSummary,
  BorrowNotice,
  CorrectionFields,
  PolicyHistory,
  readyPreview,
} from './work-policy-fields';
import { requestStage } from './request-progress';
import { canReview } from './workbench-request-decision';
import { LeaveFields } from '@/modules/hr/leave-fields';
import { leaveSubmissionHint } from './leave-deadline';

const bank: HrLeaveBank = {
  year: 1405,
  month: 10,
  annual: 14400,
  carried: 0,
  carryRemaining: 0,
  used: 9600,
  reserved: 0,
  frozen: 2400,
  future: 2400,
  available: 2400,
  yearEndCarry: 4320,
  months: Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    quota: 1200,
    used: i < 8 ? 1200 : 0,
    reserved: 0,
    remaining: i < 8 || i === 9 ? 0 : 1200,
    taken: i < 8 ? 1200 : 0,
  })),
};
const policy: WorkbenchPolicyView = {
  kind: 'leave',
  createdAt: '2026-12-27T09:00:00Z',
  stages: [
    {
      stage: 'substitute',
      status: 'APPROVED',
      reviewer: 'همکار اول',
      at: '2026-12-27T10:00:00Z',
    },
    { stage: 'manager', status: 'CURRENT', reviewer: 'مدیر بخش' },
    { stage: 'hr', status: 'WAITING', reviewer: 'مدیر کارگزینی' },
  ],
};

describe('approved office request forms', () => {
  it('collects a single date, separate optional clock times and shows the original pair', () => {
    const html = renderToStaticMarkup(
      <CorrectionFields
        value={{ date: '2026-12-27', arrival: '09:00' }}
        onChange={() => {}}
        preview={{
          original: {
            arrival: '09:18',
            departure: '17:20',
            attendanceVersion: 6,
          },
        }}
      />,
    );
    for (const text of [
      'تاریخ تردد',
      'اصلاح ساعت ورود',
      'اصلاح ساعت خروج',
      '09:18',
      '17:20',
    ])
      expect(html).toContain(text);
    expect(html).not.toContain('تاریخ اشتباه');
    expect(html.match(/type="hidden"/g)).toHaveLength(1);
    expect(
      readyPreview({ correction: { date: '2026-12-27', arrival: '09:00' } }),
    ).toEqual({ correction: { date: '2026-12-27' } });
  });
  it('offers two duration buttons and only asks for an available colleague', () => {
    const fields = (from: string, active: boolean) =>
      renderToStaticMarkup(
        <LeaveFields
          policy="employee"
          hideReason
          branchId="test"
          users={
            active
              ? [
                  {
                    id: 'p',
                    displayName: 'کارشناس دیگر',
                    username: 'colleague',
                  },
                ]
              : []
          }
          value={{ from, to: from, mode: 'روزانه', reason: '' }}
          onChange={() => {}}
        />,
      );
    const regular = fields('2026-12-27', true);
    expect(regular.match(/type="radio"/g)).toHaveLength(2);
    expect(regular).not.toContain('نیم‌روز');
    expect(regular).toContain('جانشین *');
    const thursday = fields('2026-12-24', false);
    expect(thursday).toContain('ساعتی');
    expect(thursday).toContain('روزانه');
    expect(thursday).not.toContain('جانشین *');
    expect(leaveSubmissionHint('روزانه')).not.toContain('۲ روز');
    expect(leaveSubmissionHint('ساعتی')).not.toContain('۴ نوبت');
  });
  it('shows the shared monthly balance and the exact warning before borrowing the next months', () => {
    const details = renderToStaticMarkup(<BankSummary bank={bank} />);
    expect(details).toContain('۴۰ ساعت');
    expect(details).toContain('<details');
    expect(details).not.toContain('<details open');
    const slots = renderToStaticMarkup(
      <BankSummary
        bank={{
          ...bank,
          hourly: {
            limit: 4,
            maxMinutes: 240,
            used: 1,
            reserved: 1,
            remaining: 2,
          },
        }}
      />,
    );
    expect(slots).toContain('۲ از ۴ نوبت آزاد');
    expect(slots).toContain('۴ ساعت');
    expect(details).toContain('۲۴۰ ساعت');
    const warning = renderToStaticMarkup(
      <BorrowNotice
        preview={{
          bank,
          borrowKey: 'stamp',
          allocations: [
            { month: 10, source: 11, minutes: 1200 },
            { month: 10, source: 12, minutes: 240 },
          ],
        }}
        agreed={false}
        onAgree={() => {}}
      />,
    );
    for (const word of ['بهمن', 'اسفند', '۲۴ ساعت', '۱۶ ساعت', 'checkbox'])
      expect(warning).toContain(word);
    expect(
      renderToStaticMarkup(
        <BorrowNotice preview={{ bank }} agreed={false} onAgree={() => {}} />,
      ),
    ).toBe('');
  });
  it('keeps expense review open for a posted mission and closes it for every other request', () => {
    const view: WorkbenchPolicyView = {
      ...policy,
      kind: 'mission',
      stages: [],
      applied: 'ثبت کارکرد',
    };
    const row = {
      id: 'ticket',
      policy: view,
      status: 'IN_PROGRESS',
      version: 4,
      recipientReview: true,
    };
    expect(canReview(row)).toBe(true);
    expect(canReview({ ...row, recipientReview: false })).toBe(false);
    expect(canReview({ ...row, policy: { ...view, kind: 'leave' } })).toBe(
      false,
    );
    expect(canReview({ ...row, status: 'APPROVED' })).toBe(false);
    const mission = {
      destination: 'تهران',
      from: '2026-12-27',
      to: '2026-12-27',
      startTime: '09:00',
      endTime: '17:00',
      finance: {
        amount: '1000',
        fee: '0',
        title: 'هزینه',
        costCenter: 'اداری',
        description: 'تاکسی',
        referToPetty: false,
        attachmentIds: [],
      },
    };
    expect(
      requestStage({
        ...row,
        mission,
        destinationUnit: 'منابع انسانی',
        status: 'REJECTED',
      }).label,
    ).toBe('هزینه مأموریت رد شد');
  });
  it('tracks the active step, the time and reason, and closes cancelled and rejected requests', () => {
    const html = renderToStaticMarkup(<PolicyHistory view={policy} />);
    expect(html).toContain('همکار اول');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('2026-12-27T10:00:00Z');
    expect(
      requestStage({ status: 'NEW', destinationUnit: 'فروش', policy }).label,
    ).toContain('مدیر واحد');
    expect(
      canReview({
        id: 'ticket',
        policy,
        version: 2,
        status: 'NEW',
        recipientReview: true,
      }),
    ).toBe(true);
    for (const status of ['CANCELLED', 'REJECTED', 'APPROVED'])
      expect(
        canReview({
          id: 'ticket',
          policy,
          version: 2,
          status,
          recipientReview: true,
        }),
      ).toBe(false);
    const stopped = renderToStaticMarkup(
      <PolicyHistory
        view={{
          ...policy,
          stages: [
            {
              stage: 'manager',
              reviewer: 'مدیر بخش',
              status: 'REJECTED',
              reason: 'تداخل برنامه کاری',
            },
          ],
        }}
      />,
    );
    expect(stopped).toContain('تداخل برنامه کاری');
    expect(stopped).not.toContain('در انتظار تأیید نهایی');
  });
});
