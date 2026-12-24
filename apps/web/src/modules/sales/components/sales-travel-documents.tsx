'use client';
import {
  downloadFailed,
  downloadRequested,
} from '@/components/ui/file-feedback';
import {
  Download,
  Plane,
  ShieldCheck,
  Hotel,
  FileText,
  FolderOpen,
} from 'lucide-react';
import { reservationTickets } from '@/modules/reservations/model/reservation-tickets';
import { useInsuranceDocuments } from '@/modules/reservations/components/reservation-insurance-documents';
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
import {
  ReservationTickets,
  downloadTicketPdf,
} from '@/modules/reservations/components/reservation-tickets';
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
      onClick={() => downloadRequested('دریافت مفاد قرارداد')}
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
          className="max-h-[85dvh] space-y-5 overflow-y-auto p-5 sm:max-w-4xl sm:p-6"
        >
          <DialogTitle>
            <span className="flex items-center gap-3">
              <FolderOpen className="size-10 rounded-xl bg-primary p-2 text-primary-foreground" />
              تحویل مدارک به مسافر{' '}
              {intake && (
                <bdi className="text-sm text-muted-foreground">
                  {intake.snapshot.contractNumber}
                </bdi>
              )}
            </span>
          </DialogTitle>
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
              {readiness.tickets > 0 && (
                <p>
                  تعداد بلیط‌های صادرشده:{' '}
                  {readiness.tickets.toLocaleString('fa-IR')}
                </p>
              )}
              {readiness.voucher && <p>واچر صادر شده است.</p>}
              {readiness.insured && <p>بیمه‌نامه صادر شده است.</p>}
            </section>
          )}
          {intake && (
            <PassengerDocuments
              key={contractId}
              intake={intake}
              contractId={contractId}
              unbranded={unbranded}
              setUnbranded={setUnbranded}
              preview={() => void load(true)}
            />
          )}
          {readiness && !intake && <TermsRow />}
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

const sharedRow =
  'flex flex-wrap items-center justify-between gap-3 p-4 text-sm';
function TermsRow() {
  return (
    <div className={sharedRow}>
      <strong className="flex items-center gap-2">
        <FileText className="size-9 rounded-xl bg-amber-50 p-2 text-amber-700" />
        مفاد قرارداد
      </strong>
      <SalesContractTermsDownload />
    </div>
  );
}

export function PassengerDocuments({
  intake,
  contractId,
  unbranded,
  setUnbranded,
  preview,
}: {
  intake: Intake;
  contractId: string;
  unbranded: boolean;
  setUnbranded: (v: boolean) => void;
  preview: () => void;
}) {
  const { snapshot, workflow } = intake;
  const has = (kind: string) =>
    snapshot.serviceSelections.some((s) => s.kind === kind);
  const flight = has('FLIGHT'),
    insurance = has('INSURANCE'),
    hotel = !!snapshot.hotelSelection || has('HOTEL');
  const policies = useInsuranceDocuments(contractId, true, insurance);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tickets = flight ? reservationTickets(snapshot) : [];
  const ready = policies.data?.policies.filter((p) => p.ready && p.id) ?? [];
  const passengers = (snapshot.passengerAssignments ?? []).filter((p) =>
    snapshot.passengerIds.includes(p.customerId),
  );
  const ids = new Set([
    ...passengers.map((p) => p.customerId),
    ...(policies.data?.policies.map((p) => p.customerId) ?? []),
  ]);
  async function download(id?: string) {
    setBusy(true);
    setError('');
    try {
      const { data: current } = await travelRequest<{ data: Intake }>(
        `sales/contracts/${encodeURIComponent(contractId)}/travel-documents`,
      );
      const targets = reservationTickets(current.snapshot).filter(
        (t) => !id || t.passengerId === id,
      );
      if (
        !targets.length ||
        current.id !== intake.id ||
        !current.workflow.branding
      )
        throw new Error(
          'اطلاعات بلیط تغییر کرده است. مدارک را دوباره باز کنید.',
        );
      for (const target of targets) {
        if (
          !current.ticketDocuments?.some(
            (d) => d.customerId === target.passengerId,
          )
        ) {
          await travelRequest(
            `reservations/requests/${current.id}/ticket-documents`,
            { customerId: target.passengerId },
          );
        }
      }
      await downloadTicketPdf(current, unbranded, id, contractId);
    } catch (e) {
      downloadFailed('دریافت بلیط', e);
      setError(e instanceof Error ? e.message : 'دریافت بلیط ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }
  const waiting = (
    <span className="inline-block rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-800">
      در انتظار صدور
    </span>
  );
  return (
    <div className="grid min-w-0 gap-4 text-sm">
      {(flight || insurance) && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">مدارک اختصاصی مسافران</h3>
            {flight && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !workflow.branding || !tickets.length}
                onClick={preview}
              >
                پیش‌نمایش بلیط‌ها
              </Button>
            )}
          </div>
          {insurance && policies.data?.sandbox && (
            <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
              حالت آزمایشی تراویس؛ نتیجهٔ آزمایش، بیمه‌نامهٔ واقعی مسافر نیست.
            </p>
          )}
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-start">
              <thead className="bg-muted/70">
                <tr>
                  <th className="p-4 text-start" scope="col">
                    نام مسافر
                  </th>
                  {flight && (
                    <th className="p-3" scope="col">
                      <span className="flex items-center justify-center gap-2">
                        <Plane className="size-4 text-primary" />
                        بلیط پرواز
                      </span>
                    </th>
                  )}
                  {insurance && (
                    <th className="p-3" scope="col">
                      <span className="flex items-center justify-center gap-2">
                        <ShieldCheck className="size-4 text-emerald-600" />
                        بیمه‌نامه
                      </span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {Array.from(ids, (id, index) => {
                  const person = passengers.find((p) => p.customerId === id);
                  const policy = policies.data?.policies.find(
                    (p) => p.customerId === id,
                  );
                  const ticket = tickets.find((t) => t.passengerId === id);
                  const name =
                    person?.displayNameSnapshot?.trim() ||
                    policy?.passengerName ||
                    ticket?.passengerName ||
                    'مسافر ' + (index + 1).toLocaleString('fa-IR');
                  const assigned = (kind: string) =>
                    snapshot.serviceSelections.some(
                      (s) =>
                        s.kind === kind &&
                        person?.serviceClientKeys.includes(s.clientKey),
                    );
                  return (
                    <tr key={id} className="border-t hover:bg-muted/30">
                      <th scope="row" className="min-w-32 p-4 text-start">
                        <bdi>{name}</bdi>
                        <small className="block font-normal text-muted-foreground">
                          {person &&
                            { ADT: 'بزرگسال', CHD: 'کودک', INF: 'نوزاد' }[
                              person.ageCategory
                            ]}
                        </small>
                      </th>
                      {flight && (
                        <td className="p-3 text-center">
                          {ticket ? (
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={'دانلود بلیط ' + name}
                              disabled={busy || !workflow.branding}
                              onClick={() => void download(id)}
                            >
                              <Download className="size-4" /> دریافت PDF
                            </Button>
                          ) : assigned('FLIGHT') ? (
                            waiting
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      {insurance && (
                        <td className="p-3 text-center">
                          {policy?.ready && policy.id ? (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                aria-label={'دانلود بیمه‌نامه ' + name}
                                disabled={policies.busy}
                                onClick={() =>
                                  policy.id && void policies.download(policy.id)
                                }
                              >
                                <Download className="size-4" /> دریافت PDF
                              </Button>
                              <bdi className="block text-xs text-muted-foreground">
                                {policy.policyNumber}
                              </bdi>
                            </>
                          ) : policy || assigned('INSURANCE') ? (
                            policy?.error || waiting
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t bg-muted/30 text-center">
                <tr>
                  <th scope="row" className="p-3 text-start">
                    دریافت گروهی
                  </th>
                  {flight && (
                    <td className="p-3">
                      <Button
                        size="sm"
                        disabled={busy || !workflow.branding || !tickets.length}
                        onClick={() => void download()}
                      >
                        <Download className="size-4" />
                        {busy ? 'در حال دریافت…' : 'دانلود همه بلیط‌ها'}
                      </Button>
                      <small className="mt-1 block text-muted-foreground">
                        یک فایل PDF
                      </small>
                    </td>
                  )}
                  {insurance && (
                    <td className="p-3">
                      <Button
                        size="sm"
                        disabled={policies.busy || !ready.length}
                        onClick={() => void policies.download()}
                      >
                        <Download className="size-4" />
                        {policies.busy
                          ? 'در حال دریافت…'
                          : 'دانلود همه بیمه‌نامه‌ها'}
                      </Button>
                      <small className="mt-1 block text-muted-foreground">
                        PDF جداگانه • {ready.length.toLocaleString('fa-IR')}{' '}
                        آماده
                      </small>
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
          {flight && !workflow.branding && (
            <p>سربرگ باید در رزرواسیون ثبت شود.</p>
          )}
          {flight && !tickets.length && <p>بلیطی برای دانلود موجود نیست.</p>}
          {insurance && (
            <>
              {!policies.data && !policies.error && (
                <p role="status">در حال دریافت اطلاعات بیمه…</p>
              )}
              {policies.data?.total === 0 && (
                <p>بیمه به مسافری تخصیص داده نشده است.</p>
              )}
            </>
          )}
          {(error || policies.error) && (
            <p role="alert" className="text-destructive">
              {error || policies.error}
            </p>
          )}
        </>
      )}
      <h3 className="font-bold">مدارک مشترک قرارداد</h3>
      <div className="divide-y overflow-hidden rounded-xl border">
        {hotel &&
          (workflow.voucherIssued ||
            !isFloatingSalesContract(snapshot.serviceSelections)) && (
            <div className={sharedRow}>
              <strong className="flex items-center gap-2">
                <Hotel className="size-9 rounded-xl bg-violet-50 p-2 text-violet-700" />
                واچر هتل
              </strong>
              <SalesHotelVoucher
                intake={intake}
                contractId={contractId}
                unbranded={unbranded}
              />
            </div>
          )}
        <TermsRow />
      </div>
      {(flight || hotel) && (
        <label className="flex items-center gap-2 rounded-xl bg-muted/50 p-3">
          <input
            type="checkbox"
            checked={unbranded}
            onChange={(event) => setUnbranded(event.target.checked)}
          />
          بدون لوگو، نام شرکت، فوتر و بارکد
        </label>
      )}
    </div>
  );
}
