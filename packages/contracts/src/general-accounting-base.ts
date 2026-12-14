/** Book-owned definitions. Currencies, parties, numbering and geography retain their existing owners. */
export const generalBaseFields = {
  'cost-centers': [
    {
      key: 'costType',
      label: 'نوع',
      choices: ['اداری', 'تولیدی', 'خدماتی', 'پیمانکار خارجی'],
    },
  ],
  projects: [],
  features: [
    {
      key: 'featureType',
      label: 'نوع ویژگی',
      choices: ['عددی', 'تاریخ', 'بلی/خیر', 'متنی', 'کد شرحی', 'ارجاع'],
    },
    { key: 'minimum', label: 'حداقل مقدار', when: 'عددی' },
    { key: 'maximum', label: 'حداکثر مقدار', when: 'عددی' },
    { key: 'precision', label: 'حداکثر تعداد رقم اعشار', when: 'عددی' },
    {
      key: 'calendar',
      label: 'تقویم',
      choices: ['شمسی', 'میلادی'],
      when: 'تاریخ',
    },
    {
      key: 'lengthMode',
      label: 'نوع محدودیت طول',
      choices: ['ثابت', 'حداکثر'],
      when: 'متنی',
    },
    { key: 'length', label: 'حداکثر تعداد حروف', when: 'متنی' },
    { key: 'dictionary', label: 'نوع کد و شرح', when: 'کد شرحی' },
    {
      key: 'referenceEntity',
      label: 'ارجاع به',
      when: 'ارجاع',
      choices: ['حساب معین', 'حساب تفصیلی', 'مرکز هزینه', 'پروژه'],
    },
  ],
  'fund-types': [],
  funds: [
    { key: 'fundTypeId', label: 'نوع منبع' },
    {
      key: 'fundState',
      label: 'وضعیت منبع',
      choices: ['جاری', 'وجوه مصرف نشده', 'سنواتی'],
    },
    {
      key: 'fundClass',
      label: 'طبقه اعتبار',
      choices: ['بدون طبقه', 'هزینه ای', 'سرمایه ای'],
    },
  ],
  groupings: [
    {
      key: 'entity',
      label: 'نام موجودیت',
      choices: ['حساب معین', 'حساب تفصیلی', 'مرکز هزینه', 'پروژه'],
    },
  ],
} as const;
export type GeneralBaseKind = keyof typeof generalBaseFields;
export type GeneralBaseField = {
  key: string;
  label: string;
  choices?: readonly string[];
  when?: string;
};
export function isGeneralBaseKind(value: string): value is GeneralBaseKind {
  return Object.hasOwn(generalBaseFields, value);
}
