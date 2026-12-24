'use client';
import { downloadRequested } from '@/components/ui/file-feedback';
import { useState, type Ref } from 'react';
import { usePurchaseRegistration } from './use-purchase-completion';
import {
  useInsuranceStatus,
  insuranceActionState,
} from './use-insurance-status';
import { ReservationDeliveryPermit } from '../components/reservation-delivery-permit';
import { ReservationHotelCosts } from '../components/reservation-hotel-costs';
import { ReservationPurchaseDialog } from '../components/reservation-hotel-purchase';
import { ReservationNotes } from '../components/reservation-notes';
import { PassengerCorrectionHistory } from '@/modules/sales/components/passenger-correction-history';
import { ReservationPassengers } from '../passenger-files/passengers';
import { ReservationFiles } from '../passenger-files/files';
import { EnglishHotelName } from '../components/english-hotel-name';
import { ReservationGeneralDetails } from '../components/reservation-general-details';
import { ContractPdfPreview } from '../components/contract-pdf-preview';
import { ReservationReceipts } from '../components/reservation-receipts';
import { ReservationContractEditor } from '../components/reservation-contract-editor';

import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/overlays';
import { TravelWorkflowForm } from '../components/travel-workflow-form';
import type { RequestView } from './model';
import { statusLabels } from './model';
import styles from './action-panel.module.css';
import { ReservationResponsibility } from './responsibility';

export const contractActionGroups = [
  {
    title: 'عملیات قرارداد',
    items: [
      'فرم رزواسیون',
      'بلیط',
      'ویرایش',
      'خرید',
      'مفاد',
      'واچر',
      'دریافت‌ها',
      'بیمه‌نامه',
      'مجوز تحویل مدارک',
    ],
  },
  {
    title: 'اطلاعات قرارداد',
    items: ['مشخصات کلی', 'اسامی مسافران', 'مشاهده', 'مدارک'],
  },
  {
    title: 'یادداشت‌ها',
    items: ['توضیحات', 'سودآوری رزرواسیون هتل'],
  },
] as const;

export function ContractActionContent({
  action,
  request,
}: {
  action: string;
  request: RequestView;
}) {
  if (action === 'مجوز تحویل مدارک' && request.contractId)
    return (
      <ReservationDeliveryPermit
        key={request.contractId}
        contractId={request.contractId}
      />
    );
  if (action === 'سودآوری رزرواسیون هتل' && request.contractId)
    return <ReservationHotelCosts key={request.id} id={request.id} />;
  if (action === 'خرید')
    return (
      <ReservationPurchaseDialog
        id={request.id}
        onSaved={() =>
          window.dispatchEvent(new Event('reservation-workflow-changed'))
        }
      />
    );
  if (action === 'فرم رزواسیون')
    return <TravelWorkflowForm id={request.id} action="رزرواسیون" />;
  if (action === 'مشاهده')
    return (
      <ContractPdfPreview
        contractId={request.contractId}
        contractNumber={request.contractNumber}
      />
    );
  if (action === 'ویرایش')
    return (
      <ReservationContractEditor
        requestId={request.id}
        {...(request.contractId ? { contractId: request.contractId } : {})}
        contractNumber={request.contractNumber}
      />
    );
  if (action === 'مشخصات کلی')
    return <ReservationGeneralDetails key={request.id} request={request} />;
  if (action === 'توضیحات')
    return (
      <div className="grid gap-4">
        <ReservationNotes key={request.id} id={request.id} />
        {request.contractId ? (
          <PassengerCorrectionHistory
            key={request.contractId}
            contractId={request.contractId}
          />
        ) : null}
      </div>
    );
  if (
    ['رزرواسیون', 'Confirmation', 'بلیط', 'واچر', 'بیمه‌نامه'].includes(action)
  )
    return <TravelWorkflowForm id={request.id} action={action} />;
  if (action === 'رزرواسیون') {
    return (
      <dl className={styles.details}>
        {Object.entries({
          'شماره قرارداد': request.contractNumber,
          شعبه: request.branchName,
          وضعیت: statusLabels[request.status],
          'مسئول رزرواسیون': request.assignee ?? 'تخصیص‌نیافته',
          هتل: (
            <EnglishHotelName
              hotelId={request.hotelId}
              fallback={request.hotelName ?? 'دریافت نشده'}
            />
          ),
        }).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (action === 'اسامی مسافران')
    return <ReservationPassengers key={request.id} id={request.id} readOnly />;
  if (action === 'مدارک' || action === 'پیوست')
    return <ReservationFiles key={request.id} id={request.id} />;
  if (action === 'دریافت‌ها')
    return (
      <ReservationReceipts
        key={request.contractId ?? request.id}
        {...(request.contractId ? { contractId: request.contractId } : {})}
      />
    );
  if (action === 'طرف قرارداد')
    return (
      <dl className={styles.details}>
        <div>
          <dt>طرف قرارداد</dt>
          <dd>
            {request.customerName === '—'
              ? 'در اطلاعات دریافتی موجود نیست'
              : request.customerName}
          </dd>
        </div>
      </dl>
    );
  return (
    <div className={styles.placeholder}>
      <strong>فرم {action}</strong>
      <p>جزئیات این فرم هنوز تعیین نشده است.</p>
    </div>
  );
}

export function ContractActionPanel({
  request,
  panelRef,
}: {
  request?: RequestView | undefined;
  panelRef?: Ref<HTMLElement>;
}) {
  const [openedRequest, setOpenedRequest] = useState<RequestView>();
  const dialogRequest = openedRequest ?? request;
  const insurance = useInsuranceStatus(request?.id, request?.workflowVersion);
  const insuranceState = insuranceActionState(insurance);
  const purchaseRegistered = usePurchaseRegistration(
    request?.id,
    request?.workflowVersion,
  );
  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      className={styles.panel}
      aria-label="عملیات قرارداد انتخاب‌شده"
    >
      <div className={styles.selection} aria-live="polite">
        <div className={styles.selectionIdentity}>
          <span>قرارداد انتخاب‌شده</span>
          <strong>
            {request ? request.contractNumber : 'قراردادی انتخاب نشده'}
          </strong>
          <span>
            {request
              ? request.customerName !== '—'
                ? request.customerName
                : (request.passengerNames[0] ?? 'نام مسافر دریافت نشده')
              : 'روی یک قرارداد از فهرست کلیک کنید.'}
          </span>
        </div>
        {request && (
          <ReservationResponsibility key={request.id} id={request.id} />
        )}
      </div>
      <div className={styles.groups}>
        {contractActionGroups.map((group, groupIndex) => (
          <section
            key={group.title}
            className={[styles.group, styles['group' + groupIndex]].join(' ')}
          >
            <h2>{group.title}</h2>
            <div className={styles.buttons}>
              {group.items.map((action) =>
                action === 'مفاد' ? (
                  request ? (
                    <a
                      key={action}
                      href="/contracts/terms.pdf"
                      download="مفاد.pdf"
                      onClick={() => downloadRequested('دریافت مفاد قرارداد')}
                      className={`${styles.action} ${styles.download}`}
                      aria-label="دریافت PDF مفاد قرارداد"
                    >
                      {action}
                    </a>
                  ) : (
                    <button
                      key={action}
                      type="button"
                      disabled
                      className={styles.action}
                    >
                      {action}
                    </button>
                  )
                ) : (
                  <Dialog
                    key={action}
                    onOpenChange={(open) =>
                      setOpenedRequest(open ? request : undefined)
                    }
                  >
                    <DialogTrigger asChild>
                      <button
                        type="button"
                        disabled={
                          !request ||
                          (action === 'واچر' && !request.voucherReady)
                        }
                        className={[
                          styles.action,
                          action === 'بیمه‌نامه' &&
                          request?.status !== 'CANCELLED'
                            ? insuranceState === 'ready'
                              ? styles.insuranceReady
                              : insuranceState === 'incomplete'
                                ? styles.insuranceIncomplete
                                : ''
                            : '',
                          action === 'توضیحات' && request?.hasNotes
                            ? styles.hasNotes
                            : '',
                          action === 'خرید' &&
                          purchaseRegistered &&
                          request?.status !== 'CANCELLED'
                            ? styles.purchaseRegistered
                            : '',
                        ].join(' ')}
                        data-insurance-status={
                          action === 'بیمه‌نامه' ? insuranceState : undefined
                        }
                        title={
                          action === 'بیمه‌نامه' && insurance
                            ? insurance.sandbox
                              ? 'بیمه آزمایشی؛ برای مشاهدهٔ وضعیت مسافران کلیک کنید.'
                              : 'برای مشاهدهٔ وضعیت مسافران کلیک کنید.'
                            : undefined
                        }
                        data-purchase-registered={
                          action === 'خرید'
                            ? purchaseRegistered &&
                              request?.status !== 'CANCELLED'
                            : undefined
                        }
                        aria-label={
                          action === 'توضیحات' && request?.hasNotes
                            ? 'توضیحات؛ این قرارداد یادداشت دارد'
                            : action
                        }
                      >
                        {action}
                      </button>
                    </DialogTrigger>
                    {dialogRequest && (
                      <DialogContent
                        dir="rtl"
                        onOpenAutoFocus={(event) => {
                          // Focusing the first picker would cover the next field and bring up the phone keyboard.
                          if (
                            window.matchMedia('(width < 64rem)').matches &&
                            event.target instanceof HTMLElement
                          ) {
                            event.preventDefault();
                            event.target.focus({ preventScroll: true });
                          }
                        }}
                        className={`${styles.operationDialog} max-h-[92dvh] overflow-y-auto ${['مشاهده', 'دریافت‌ها', 'ویرایش', 'فرم رزواسیون'].includes(action) ? 'sm:max-w-6xl' : 'sm:max-w-3xl'}`}
                      >
                        <DialogTitle className="pe-10">{action}</DialogTitle>
                        <DialogDescription>
                          قرارداد {dialogRequest.contractNumber} ·{' '}
                          {dialogRequest.customerName !== '—'
                            ? dialogRequest.customerName
                            : (dialogRequest.passengerNames[0] ??
                              dialogRequest.branchName)}
                        </DialogDescription>
                        <ContractActionContent
                          action={action}
                          request={dialogRequest}
                        />
                      </DialogContent>
                    )}
                  </Dialog>
                ),
              )}
            </div>
          </section>
        ))}
      </div>
    </aside>
  );
}
