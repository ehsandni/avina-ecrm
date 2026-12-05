'use client';
import { ReservationInsuranceDocuments } from '@/modules/reservations/components/reservation-insurance-documents';
import { useRef, useState } from 'react';
import { salesApi } from '../api/client';
import { isFloatingSalesContract } from '@nora/contracts';
import type {
  ReservationIntakeV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/overlays';
import { travelRequest } from '@/modules/reservations/components/travel-workflow-form';
import { TravelDocument } from '@/modules/reservations/components/travel-document';
import { ReservationTickets } from '@/modules/reservations/components/reservation-tickets';
type Intake = ReservationIntakeV1 & { workflow: TravelWorkflowStateV1 };

export function SalesHotelVoucher({
  intake,
  unbranded,
  contractId,
}: {
  intake: Intake;
  unbranded: boolean;
  contractId: string;
}) {
  const hasHotel =
    !!intake.snapshot.hotelSelection ||
    intake.snapshot.serviceSelections.some(
      (service) => service.kind === 'HOTEL',
    );
  if (!hasHotel) return null;
  if (intake.workflow.voucherIssued) {
    return (
      <TravelDocument
        intake={intake}
        voucher
        unbranded={unbranded}
        salesContractId={contractId}
      />
    );
  }
  return !isFloatingSalesContract(intake.snapshot.serviceSelections) ? (
    <p>واچر هنوز صادر نشده است.</p>
  ) : null;
}

export function SalesContractTermsDownload() {
  return (
    <a
      href="/contracts/terms.pdf"
      download="مفاد-قرارداد.pdf"
      aria-label="دانلود PDF مفاد قرارداد"
      className="inline-flex min-h-10 items-center justify-center rounded-lg border border-primary/25 bg-background px-4 text-sm font-semibold text-primary transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      دانلود مفاد قرارداد
    </a>
  );
}

export function SalesTravelDocuments({
  contractId,
  className,
  label = 'مدارک مسافر · تأیید مالی',
}: {
  contractId: string;
  className?: string;
  label?: string;
}) {
  const [readiness, setReadiness] =
    useState<Awaited<ReturnType<typeof salesApi.documentReadiness>>['data']>();
  const request = useRef(0);
  const [intake, setIntake] = useState<Intake>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState(false);
  const [unbranded, setUnbranded] = useState(false);
  const [open, setOpen] = useState(false);
  async function load(showTicket = false) {
    const version = ++request.current;
    setOpen(true);
    setReadiness(undefined);
    setBusy(true);
    setError('');
    setIntake(undefined);
    setTicket(false);
    try {
      const { data: status } = await salesApi.documentReadiness(contractId);
      if (request.current !== version) return;
      setReadiness(status);
      if (!status.deliverable) return;
      const { data } = await travelRequest<{ data: Intake }>(
        `sales/contracts/${contractId}/travel-documents`,
      );
      if (request.current !== version) return;
      setIntake(data);
      setTicket(showTicket);
    } catch (e) {
      if (request.current === version)
        setError(e instanceof Error ? e.message : 'مدارک در دسترس نیست.');
    } finally {
      if (request.current === version) setBusy(false);
    }
  }
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className={className}
        disabled={busy}
        onClick={() => void load()}
      >
        {label}
      </Button>

      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (!value) {
            request.current++;
            setBusy(false);
            setIntake(undefined);
            setTicket(false);
            setUnbranded(false);
          }
        }}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[85dvh] space-y-5 overflow-y-auto p-5 sm:max-w-3xl sm:p-6"
        >
          <DialogTitle>مدارک مجاز برای تحویل به مسافر</DialogTitle>
          <DialogDescription>
            دسترسی در هر بار دریافت با مجوز مالی کنترل می‌شود.
          </DialogDescription>
          {busy && <p role="status">در حال دریافت اطلاعات…</p>}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {readiness && !readiness.deliverable && (
            <section className="space-y-2 rounded-xl border p-4">
              <p>
                {['DRAFT', 'PENDING_CONFIRMATION'].includes(
                  readiness.contractStatus,
                )
                  ? 'قرارداد در انتظار تأیید نهایی است.'
                  : 'تحویل مدارک هنوز مجاز نیست.'}
              </p>
              <p>
                {readiness.financeApproved
                  ? 'تحویل مدارک به تأیید مالی رسیده است.'
                  : 'تحویل مدارک در انتظار تأیید مالی است.'}
              </p>
              <p>
                تعداد بلیط‌های صادرشده:{' '}
                {readiness.tickets.toLocaleString('fa-IR')}
              </p>
              {readiness.voucher && <p>واچر صادر شده است.</p>}
              {readiness.insured && <p>بیمه‌نامه صادر شده است.</p>}
            </section>
          )}
          {readiness && (
            <section
              aria-labelledby="sales-contract-terms-title"
              className="rounded-xl border border-border bg-muted/30 p-4"
            >
              <h3 id="sales-contract-terms-title" className="text-sm font-bold">
                مفاد قرارداد
              </h3>
              <p className="mt-1 mb-3 text-xs text-muted-foreground">
                نسخهٔ مرجع مفاد قرارداد را می‌توانید دریافت کنید.
              </p>
              <SalesContractTermsDownload />
            </section>
          )}
          {intake && (
            <>
              {intake.snapshot.serviceSelections.some(
                (service) => service.kind === 'INSURANCE',
              ) && <ReservationInsuranceDocuments id={contractId} sales />}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={unbranded}
                  onChange={(event) => setUnbranded(event.target.checked)}
                />
                بدون لوگو، نام شرکت، فوتر و بارکد
              </label>
              <Button
                className="min-h-11 w-full sm:w-auto"
                disabled={busy || !intake.workflow.branding}
                onClick={() => void load(true)}
              >
                دریافت بلیط مسافران
              </Button>
              {!intake.workflow.branding && (
                <p>سربرگ باید در رزرواسیون ثبت شود.</p>
              )}
              <SalesHotelVoucher
                intake={intake}
                unbranded={unbranded}
                contractId={contractId}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
      {ticket && intake && (
        <ReservationTickets
          request={intake}
          unbranded={unbranded}
          branding={intake.workflow.branding}
          salesContractId={contractId}
          onClose={() => setTicket(false)}
        />
      )}
    </>
  );
}
