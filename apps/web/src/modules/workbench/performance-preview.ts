import type {
  WorkbenchPerformanceResponseV1,
  WorkbenchHrPerformanceRecordV1,
} from '@nora/contracts';

export function previewPerformance(response: WorkbenchPerformanceResponseV1) {
  if (
    process.env.NODE_ENV !== 'development' ||
    location.hostname !== 'localhost' ||
    (new URLSearchParams(location.search).get('previewPerformance') !== '1' &&
      new URLSearchParams(location.search).get('previewWorkbench') !== '1' &&
      sessionStorage.getItem('workbench-preview') !== '1') ||
    response.hr.status !== 'ready' ||
    response.hr.data.employee?.personnelCode !== 'DEMO-WB-1224'
  )
    return response;
  const hr = response.hr.data;
  const date = (i: number) =>
    new Date(Date.parse(response.generatedAt) + 12600000 - i * 86400000)
      .toISOString()
      .slice(0, 10);
  const month = (i: number) =>
    new Date(date(i) + 'T12:00Z').toLocaleDateString('fa-IR', {
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Tehran',
    });
  const elapsedDay = Number(
    new Intl.DateTimeFormat('en-US-u-ca-persian', {
      day: 'numeric',
      timeZone: 'Asia/Tehran',
    }).format(new Date(response.generatedAt)),
  );
  const record = (
    id: string,
    data: Record<string, string>,
  ): WorkbenchHrPerformanceRecordV1 => ({
    id,
    status: 'تأیید شده',
    updatedAt: response.generatedAt,
    fields: Object.entries(data).map(([label, value]) => ({ label, value })),
  });
  const factor =
    response.period.days === 30 ? 1 : response.period.days === 90 ? 3 : 12;
  const attendanceHistory = Array.from(
    { length: response.period.days },
    (_, i) => i,
  )
    .filter((i) => new Date(date(i)).getUTCDay() !== 5 || i === 0)
    .map((i) => {
      const short = new Date(date(i)).getUTCDay() === 4;
      const lateMinutes = i % 3 === 0 ? 8 : 0;
      const overtimeMinutes = i % 3 === 1 ? 30 : 0;
      const deficitMinutes = i % 3 === 2 ? 10 : 0;
      return {
        date: date(i),
        firstIn: lateMinutes ? '09:23' : '09:00',
        lastOut: short
          ? deficitMinutes
            ? '13:50'
            : overtimeMinutes
              ? '15:00'
              : '14:00'
          : deficitMinutes
            ? '16:50'
            : overtimeMinutes
              ? '18:00'
              : '17:00',
        registrationType:
          i % 4 === 2 ? ('manual' as const) : ('device' as const),
        lateMinutes,
        overtimeMinutes,
        deficitMinutes: lateMinutes + deficitMinutes,
        dailyPenaltyToman: String(50000 * (lateMinutes + deficitMinutes)),
      };
    });
  const sum = (key: 'lateMinutes' | 'overtimeMinutes' | 'deficitMinutes') =>
    attendanceHistory
      .filter((row) => row.date >= date(elapsedDay - 1))
      .reduce((s, row) => s + row[key], 0);
  const amounts = (count: number) => [
    { currencyCode: 'IRR', amount: String(count * 185000000) },
    { currencyCode: 'USD', amount: String(count * 320) },
  ];
  const previousDays = Number(
    new Intl.DateTimeFormat('en-US-u-ca-persian', {
      day: 'numeric',
      timeZone: 'Asia/Tehran',
    }).format(new Date(date(elapsedDay) + 'T12:00Z')),
  );
  function period(length: number, previous: boolean) {
    const counts = Array.from(
      { length },
      (_, i) => (previous ? [1, 2, 1, 1, 3] : [2, 1, 3, 2, 1])[i % 5]!,
    );
    const contracts = counts.reduce((s, n) => s + n, 0);
    // Independent daily currency mix makes currency switching visible in preview.
    const daily = counts.map((n, i) => ({
      day: i + 1,
      amounts: [
        { currencyCode: 'IRR', amount: String(n * 185000000) },
        {
          currencyCode: 'USD',
          amount: String(
            n *
              (previous
                ? [240, 560, 180, 400, 320][i % 5]!
                : [480, 160, 240, 600, 200][i % 5]!),
          ),
        },
      ],
    }));
    const sum = (rows: typeof daily) =>
      ['IRR', 'USD'].map((currencyCode) => ({
        currencyCode,
        amount: String(
          rows.reduce(
            (value, row) =>
              value +
              Number(
                row.amounts.find((item) => item.currencyCode === currencyCode)!
                  .amount,
              ),
            0,
          ),
        ),
      }));
    return {
      contracts,
      people: contracts * 2,
      amounts: sum(daily),
      throughElapsedDay: sum(daily.slice(0, elapsedDay)),
      daily,
    };
  }
  const current = period(elapsedDay, false),
    previous = period(previousDays, true);
  const total =
    current.contracts +
    previous.daily
      .slice(-Math.max(0, 30 - elapsedDay))
      .slice(0, Math.max(0, 30 - elapsedDay))
      .reduce((s, d) => s + Number(d.amounts[0]!.amount) / 185000000, 0) +
    (factor - 1) * 48;
  function routeAmounts(monthData: ReturnType<typeof period>, index: number) {
    const counts = [0, 1, 2].map((i) =>
      Math.floor((monthData.contracts + i) / 3),
    );
    const before = counts.slice(0, index).reduce((a, b) => a + b, 0);
    return monthData.amounts.map((item) => ({
      currencyCode: item.currencyCode,
      amount: String(
        monthData.contracts
          ? Math.floor(
              (Number(item.amount) * (before + counts[index]!)) /
                monthData.contracts,
            ) - Math.floor((Number(item.amount) * before) / monthData.contracts)
          : 0,
      ),
    }));
  }
  const routes = ['تهران به استانبول', 'تهران به دبی', 'تهران به کیش'].map(
    (label, i) => {
      const contracts = Math.floor((current.contracts + i) / 3),
        previousContracts = Math.floor((previous.contracts + i) / 3);
      return {
        label,
        originId: 'demo',
        destinationId: String(i),
        contracts,
        previousContracts,
        people: contracts * 2,
        previousPeople: previousContracts * 2,
        amounts: routeAmounts(current, i),
        previousAmounts: routeAmounts(previous, i),
      };
    },
  );
  const sample: WorkbenchPerformanceResponseV1 = {
    ...response,
    hr: {
      status: 'ready',
      data: {
        ...hr,
        attendanceHistory,
        todayAttendance: attendanceHistory[0]!,
        todayShift:
          new Date(date(0)).getUTCDay() === 4
            ? '09:00 – 14:00'
            : '09:00 – 17:00',
        monthlyAttendance: {
          period: month(0),
          lateMinutes: sum('lateMinutes'),
          overtimeMinutes: sum('overtimeMinutes'),
          deficitMinutes: sum('deficitMinutes'),
        },
        approvedLeaveCount: 2 * factor,
        monthlyLeave: {
          usedDays: 1,
          remainingDays: 1,
          remainingSlots: 3,
          slotMinutes: 240,
        },
        leaveYear: Number(date(0).slice(0, 4)),
        leaveBalances: [
          { type: 'استحقاقی', granted: '24', used: '9', balance: '15' },
        ],
        shifts: [
          record('shift', {
            'عنوان شیفت': 'شیفت اداری',
            'شنبه تا چهارشنبه': '09:00 – 17:00',
            پنجشنبه: '09:00 – 14:00',
          }),
        ],
        latestPayslip: hr.payslipVisible
          ? record('pay', {
              دوره: month(elapsedDay),
              'خالص پرداختی': '۴۵٬۸۰۰٬۰۰۰',
              ارز: 'تومان',
            })
          : null,
      },
    },
    sales:
      response.sales.status === 'ready'
        ? {
            status: 'ready',
            data: {
              contracts: total + 3 * factor,
              confirmedContracts: total,
              customers: total - 5 * factor,
              amounts: amounts(total),
              partial: false,
              monthly: {
                currentLabel: month(0),
                previousLabel: month(elapsedDay),
                elapsedDay,
                current,
                previous,
                routes,
              },
            },
          }
        : response.sales,
  };
  return sample;
}
