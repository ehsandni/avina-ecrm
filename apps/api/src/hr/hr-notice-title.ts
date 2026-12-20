const subjects: Record<string, string> = {
  radanLeave: 'درخواست مرخصی',
  leave: 'مرخصی',
  radanMission: 'درخواست مأموریت',
  mission: 'مأموریت',
  attendance: 'تردد',
  shift: 'شیفت',
  corrections: 'اصلاح تردد',
  units: 'واحد سازمانی',
  checkins: 'ورود و خروج',
  overtime: 'اضافه‌کاری',
  leavePolicies: 'قوانین مرخصی',
  leaveGrants: 'سهمیه مرخصی',
  active: 'قرارداد',
  applicants: 'پرونده متقاضی',
  transfer: 'انتقال',
  promotion: 'ارتقای شغلی',
  separation: 'قطع همکاری',
  onboarding: 'شروع همکاری',
  approvalStages: 'مراحل تأیید',
};
const actions: Record<string, string> = {
  'employee.create': 'پرونده پرسنلی ایجاد شد',
  'employee.delete': 'پرونده پرسنلی بایگانی شد',
  'employee.update': 'پرونده پرسنلی به‌روز شد',
  'employee.identity.name': 'نام کارمند تغییر کرد',
  'employee.identity': 'اطلاعات هویتی تغییر کرد',
  'employee.assignment': 'سمت سازمانی تغییر کرد',
  'employee.assignment.correct': 'سمت سازمانی اصلاح شد',
  'employee.extension': 'شماره داخلی تغییر کرد',
  'personnel.profile.create': 'پروفایل پرسنلی ایجاد شد',
  'personnel.profile.update': 'پروفایل پرسنلی ویرایش شد',
  'personnel.profile.remove': 'پروفایل پرسنلی حذف شد',
  'attendance.activation': 'تنظیمات حضور و غیاب تغییر کرد',
  'attendance.manual': 'تردد دستی ثبت شد',
  'attendance.process': 'ترددها پردازش شدند',
  'attendance.close': 'دوره تردد بسته شد',
  'attendance.device.import': 'ترددها از دستگاه دریافت شدند',
  'shift.assign-template': 'الگوی شیفت تخصیص یافت',
  'shift.assign-weekly': 'شیفت هفتگی تخصیص یافت',
  'shift.calendar': 'تقویم شیفت تغییر کرد',
  'leave.grant': 'سهمیه مرخصی ثبت شد',
  'leave.minutes': 'مانده مرخصی تغییر کرد',
  'leave.substitute': 'وضعیت جانشین مرخصی تغییر کرد',
  'leave.transfer.configure': 'قوانین انتقال مرخصی تغییر کرد',
  'payslips.import': 'فیش‌های حقوقی وارد شدند',
  'assignment.apply': 'ابلاغ سازمانی اعمال شد',
  'contract.state': 'وضعیت قرارداد تغییر کرد',
  'reference.shared.sync': 'اطلاعات پایه همگام شد',
  'reference.shared.delete': 'اطلاعات پایه بایگانی شد',
  'finance.batch': 'عملیات گروهی مالی ثبت شد',
  'organization.companyScope.migrate': 'دامنه سازمانی تغییر کرد',
};
const verbs: Record<string, string> = {
  'record.create': 'ثبت شد',
  'record.update': 'ویرایش شد',
  'record.cancel': 'لغو شد',
  'record.delete': 'بایگانی شد',
  'record.approve': 'بررسی شد',
};
export function hrNoticeTitle(
  row: {
    action: string;
    title: string;
    record?: { tab: string; section: string } | null;
    employee?: { name: string } | null;
    sensitive?: boolean;
  },
  canIdentify: boolean,
) {
  if (
    ![
      'تغییر منابع انسانی ثبت شد',
      'رکورد منابع انسانی بایگانی شد',
      'درخواست منابع انسانی تأیید شد',
    ].includes(row.title)
  )
    return row.title;
  const subject =
    subjects[row.record?.tab ?? ''] ??
    (
      {
        requests: 'درخواست پرسنلی',
        time: 'برنامه حضور و غیاب',
        payroll: 'رکورد حقوق و دستمزد',
        organization: 'اطلاعات سازمانی',
        contracts: 'قرارداد',
      } as Record<string, string>
    )[row.record?.section ?? ''] ??
    'رکورد منابع انسانی';
  const verb = verbs[row.action];
  const text = actions[row.action] ?? (verb ? subject + ' ' + verb : row.title);
  return canIdentify && !row.sensitive && row.employee?.name
    ? text + ' · ' + row.employee.name
    : text;
}
