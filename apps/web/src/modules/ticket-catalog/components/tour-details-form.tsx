'use client';
import type { ReactNode } from 'react';
import { SearchCombobox } from '@/components/ui/search-combobox';
import type {
  BranchReference,
  MasterDataRecord,
  TourPackageInputV1,
} from '@nora/contracts';
import {
  Button,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  FormField,
  Input,
  Textarea,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui';
import { TourImageUpload } from './tour-image-upload';

type Details = NonNullable<TourPackageInputV1['details']>;
type Step = NonNullable<Details['itinerary']>[number];
const prose = [
  ['summary', 'خلاصه تور'],
  ['requiredDocuments', 'مدارک لازم تور'],
  ['services', 'خدمات تور'],
  ['installmentTerms', 'شرایط اقساط'],
  ['refundRules', 'قوانین استرداد تور'],
] as const;
const kinds = [
  ['START', 'شروع تور'],
  ['TRANSPORT', 'پرواز یا جابه‌جایی'],
  ['TRANSIT', 'توقف یا ترانزیت'],
  ['STAY', 'مقصد و اقامت'],
  ['EVENT', 'برنامه و رویداد'],
  ['END', 'پایان سفر'],
] as const;

function Menu({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: string;
  choices: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
}) {
  return (
    <FormField label={label}>
      <Select
        value={value || 'none'}
        onValueChange={(v) => onChange(v === 'none' ? '' : v)}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder="انتخاب کنید" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">انتخاب نشده</SelectItem>
          {choices.map(([id, name]) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}

export function TourDetailsForm({
  value = { version: 1 },
  onChange,
  airlines,
  airports,
  destinationAirports = [],
  branchId,
  imageBranchControl,
  onImageChange,
  onImageBusyChange,
}: {
  value?: Details;
  onChange: (value: Details) => void;
  currencies?: MasterDataRecord[];
  airlines: MasterDataRecord[];
  airports: MasterDataRecord[];
  destinationAirports?: MasterDataRecord[];
  branches: BranchReference[];
  branchId: string;
  imageBranchControl?: ReactNode;
  onImageChange?: (id: string | undefined) => void;
  onImageBusyChange?: ((busy: boolean) => void) | undefined;
}) {
  function patch(key: keyof Details, item: unknown) {
    const next = { ...value, [key]: item };
    if (item === '' || item === undefined) delete next[key];
    onChange(next);
  }
  function stepPatch(index: number, key: keyof Step, item: unknown) {
    const steps = [...(value.itinerary ?? [])];
    const next = { ...steps[index], [key]: item };
    if (item === '' || item === undefined) delete next[key];
    steps[index] = next;
    patch('itinerary', steps);
  }
  const numberValue = (raw: string) => (raw === '' ? undefined : Number(raw));
  return (
    <Tabs
      defaultValue="intro"
      dir="rtl"
      className="col-span-full min-w-0 space-y-2 [&_input:not([type=checkbox])]:h-9 [&_button[role=combobox]]:h-9 [&_textarea]:min-h-16 [&_textarea]:py-2"
    >
      <TabsList
        aria-label="جزئیات تعریف تور"
        className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4"
      >
        <TabsTrigger value="intro">معرفی و شرایط</TabsTrigger>
        <TabsTrigger value="transport">مشخصات سفر</TabsTrigger>
        <TabsTrigger value="itinerary">برنامه سفر</TabsTrigger>
        <TabsTrigger value="image">تصویر تور</TabsTrigger>
      </TabsList>
      <TabsContent
        forceMount
        value="intro"
        className="mt-0 max-h-72 space-y-2 overflow-y-auto overscroll-contain rounded-xl border p-3 data-[state=inactive]:hidden sm:h-64"
      >
        <h4 className="font-bold">معرفی و شرایط تور</h4>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {prose.map(([key, label]) => (
            <FormField key={key} label={label}>
              <Textarea
                aria-label={label}
                rows={2}
                maxLength={key === 'summary' ? 500 : 5000}
                value={value[key] ?? ''}
                onChange={(e) => patch(key, e.target.value)}
              />
            </FormField>
          ))}
        </div>
      </TabsContent>
      <TabsContent
        forceMount
        value="transport"
        className="mt-0 max-h-72 space-y-2 overflow-y-auto overscroll-contain rounded-xl border p-3 data-[state=inactive]:hidden sm:h-64"
      >
        <h4 className="font-bold">مشخصات سفر و حمل‌ونقل</h4>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Menu
            label="فرودگاه مبدأ"
            value={value.originAirportCode ?? ''}
            choices={airports
              .filter((a) => a.attributes.iataCode)
              .map((a) => [
                String(a.attributes.iataCode),
                `${a.name} (${a.attributes.iataCode})`,
              ])}
            onChange={(v) => patch('originAirportCode', v)}
          />
          <Menu
            label="فرودگاه مقصد"
            value={value.destinationAirportCode ?? ''}
            choices={destinationAirports.map((airport) => [
              String(airport.attributes.iataCode),
              `${airport.name} (${airport.attributes.iataCode})`,
            ])}
            onChange={(v) => patch('destinationAirportCode', v)}
          />
          <FormField label="امتیاز تور از ۵">
            <Input
              aria-label="امتیاز تور از ۵"
              type="number"
              min={0}
              max={5}
              step={0.1}
              value={value.rating ?? ''}
              onChange={(e) => patch('rating', numberValue(e.target.value))}
            />
          </FormField>
          <Menu
            label="نوع حمل‌ونقل"
            value={value.transport ?? ''}
            choices={[
              ['FLIGHT', 'هواپیما'],
              ['TRAIN', 'قطار'],
            ]}
            onChange={(v) => {
              const next = { ...value };
              if (v) next.transport = v as NonNullable<Details['transport']>;
              else delete next.transport;
              if (v === 'TRAIN') {
                delete next.airlineName;
                delete next.flightPrice;
              }
              onChange(next);
            }}
          />
          {value.transport !== 'TRAIN' && (
            <Menu
              label="ایرلاین"
              value={value.airlineName ?? ''}
              choices={airlines.map((a) => [a.name, a.name])}
              onChange={(v) => patch('airlineName', v)}
            />
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={value.ticketIncluded ?? true}
              onChange={(e) => patch('ticketIncluded', e.target.checked)}
            />
            بلیط در پکیج محاسبه شده است
          </label>
        </div>
      </TabsContent>
      <TabsContent
        forceMount
        value="itinerary"
        className="mt-0 max-h-72 space-y-2 overflow-y-auto overscroll-contain rounded-xl border p-3 data-[state=inactive]:hidden sm:h-64"
      >
        <div className="flex items-center justify-between gap-3">
          <h4 className="font-bold">برنامه سفر و رویدادهای تور</h4>
          <Button
            type="button"
            variant="outline"
            disabled={(value.itinerary?.length ?? 0) >= 100}
            onClick={() => patch('itinerary', [...(value.itinerary ?? []), {}])}
          >
            افزودن مرحله
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          مراحل به همین ترتیب نمایش داده می‌شوند. تاریخ هر نوبت جداست؛ اینجا فقط
          ساعت ۲۴ ساعته و مدت‌زمان را وارد کنید. تمام مشخصات مرحله اختیاری‌اند.
        </p>
        {(value.itinerary ?? []).map((step, index) => (
          <div
            key={index}
            className="space-y-3 rounded-xl border bg-primary/5 p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h5 className="me-auto font-semibold">مرحله {index + 1}</h5>
              {([-1, 1] as const).map((delta) => (
                <Button
                  key={delta}
                  type="button"
                  variant="outline"
                  disabled={
                    index + delta < 0 ||
                    index + delta >= value.itinerary!.length
                  }
                  onClick={() => {
                    const steps = [...value.itinerary!];
                    [steps[index], steps[index + delta]] = [
                      steps[index + delta]!,
                      steps[index]!,
                    ];
                    patch('itinerary', steps);
                  }}
                >
                  {delta === -1 ? 'بالاتر' : 'پایین‌تر'}
                </Button>
              ))}
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  patch(
                    'itinerary',
                    value.itinerary!.filter((_, i) => i !== index),
                  )
                }
              >
                حذف مرحله {index + 1}
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Menu
                label={`نوع مرحله ${index + 1}`}
                value={step.kind ?? ''}
                choices={kinds}
                onChange={(v) => stepPatch(index, 'kind', v)}
              />
              {(
                [
                  ['title', 'عنوان مرحله'],
                  ['location', 'شهر یا محل رویداد'],
                  ['startTime', 'ساعت شروع (14:30)'],

                  ['cabinClass', 'کلاس سفر'],
                ] as const
              ).map(([key, label]) => (
                <FormField key={key} label={label}>
                  <Input
                    aria-label={`${label} مرحله ${index + 1}`}
                    value={step[key] ?? ''}
                    maxLength={key === 'startTime' ? 5 : 160}
                    dir={key === 'startTime' ? 'ltr' : undefined}
                    onChange={(e) => stepPatch(index, key, e.target.value)}
                  />
                </FormField>
              ))}
              <SearchCombobox
                id={'tour-step-transport-' + index}
                label="وسیله جابه‌جایی"
                value={step.transport ?? ''}
                selectedLabel={step.transport}
                options={[
                  { value: '', label: 'انتخاب کنید' },
                  ...[
                    'اتوبوس',
                    'قطار',
                    'هواپیما',
                    ...(step.transport &&
                    !['اتوبوس', 'قطار', 'هواپیما'].includes(step.transport)
                      ? [step.transport]
                      : []),
                  ].map((value) => ({ value, label: value })),
                ]}
                onValueChange={(value) => stepPatch(index, 'transport', value)}
              />
              {(
                [
                  ['stayDays', 'مدت اقامت (روز)', 366],
                  ['durationMinutes', 'مدت‌زمان (دقیقه)', 527040],
                  ['baggageKg', 'بار مجاز (کیلوگرم)', 1000],
                ] as const
              ).map(([key, label, max]) => (
                <FormField key={key} label={label}>
                  <Input
                    aria-label={`${label} مرحله ${index + 1}`}
                    type="number"
                    min={0}
                    max={max}
                    step={key === 'baggageKg' ? 0.1 : 1}
                    value={step[key] ?? ''}
                    onChange={(e) =>
                      stepPatch(index, key, numberValue(e.target.value))
                    }
                  />
                </FormField>
              ))}
              <FormField label="توضیحات این مرحله">
                <Textarea
                  aria-label={`توضیحات مرحله ${index + 1}`}
                  maxLength={2000}
                  value={step.description ?? ''}
                  onChange={(e) =>
                    stepPatch(index, 'description', e.target.value)
                  }
                />
              </FormField>
            </div>
          </div>
        ))}
      </TabsContent>
      <TabsContent
        forceMount
        value="image"
        className="mt-0 max-h-72 space-y-2 overflow-y-auto overscroll-contain rounded-xl border p-3 data-[state=inactive]:hidden sm:h-64"
      >
        <h4 className="font-bold">تصویر تور</h4>
        {imageBranchControl}
        <TourImageUpload
          key={branchId}
          onBusyChange={onImageBusyChange}
          branchId={branchId}
          documentId={value.imageDocumentId}
          onChange={(id) => {
            if (onImageChange) onImageChange(id);
            else patch('imageDocumentId', id);
          }}
        />
      </TabsContent>
    </Tabs>
  );
}
