'use client';
import { showActionResult, showActionFailure } from '@/components/ui/toast';
import { downloadFailed } from '@/components/ui/file-feedback';
import { saveOutputFiles } from '@/lib/mobile-output';
import { usePublicDocumentLink } from '@/modules/travel-documents/public/use-public-document-link';
import { travelRequest } from './travel-workflow-form';
import type {
  ReservationTicketDocumentV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';
import { readTicketAirlineMarks } from '@/modules/ticket-catalog/public/airline-marks';
import type { TicketLayoutAirline } from '@/components/travel/flight-ticket-layout';

import {
  readTicketDocumentFacts,
  type TicketDocumentFacts,
} from '@/modules/ticket-catalog/public/document-details';
import { useEffect, useState } from 'react';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { createPortal, flushSync } from 'react-dom';
import { useTravelLogo } from './travel-document';
import { DocumentPreview } from './document-preview';
import type { ReservationIntakeV1, TravelBrandingV1 } from '@nora/contracts';
import { salesContractFlights } from '@nora/contracts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { masterDataApi } from '@/modules/master-data/api/client';
import { FlightTicketSheet } from '@/modules/sales/public/tickets';
import { reservationTickets } from '../model/reservation-tickets';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import {
  passengerFilesRequest,
  type PassengersResponse,
} from '../passenger-files/client';

export function ReservationTickets({
  request: suppliedRequest,
  branding = null,
  salesContractId,
  unbranded = false,
  onClose,
}: {
  request: ReservationIntakeV1;
  branding?: TravelBrandingV1 | null;
  salesContractId?: string;
  unbranded?: boolean;
  onClose: () => void;
}) {
  const [currentRequest, setCurrentRequest] =
    useState<ReservationIntakeV1 | null>(null);
  const [revision, setRevision] = useState(0);
  const request =
    currentRequest?.id === suppliedRequest.id
      ? currentRequest
      : suppliedRequest;
  useEffect(() => {
    const refresh = () => setRevision((v) => v + 1);
    window.addEventListener('reservation-workflow-changed', refresh);
    return () =>
      window.removeEventListener('reservation-workflow-changed', refresh);
  }, []);
  const { logo } = useTravelLogo(
    branding,
    unbranded || branding?.ticketWithoutLogo === true,
    salesContractId,
  );
  const canEdit =
    useAccessPermissions()?.includes('reservations.documents.manage') ?? false;
  const [flightNumbers, setFlightNumbers] = useState<Record<string, string>>(
    {},
  );
  const [flightNumbersReady, setFlightNumbersReady] = useState('');
  const flightContextKey = `${request.id}:${salesContractId ?? ''}`;
  const [documents, setDocuments] = useState<
    readonly ReservationTicketDocumentV1[]
  >(request.ticketDocuments ?? []);
  const [numberChoices, setNumberChoices] = useState<
    Array<{
      customerId: string;
      automatic: boolean;
      document: ReservationTicketDocumentV1 | null;
    }>
  >([]);
  const [manualNumbers, setManualNumbers] = useState<Record<string, string>>(
    {},
  );
  const [issuing, setIssuing] = useState(false);
  useEffect(() => {
    let active = true;
    void travelRequest<{ data: typeof numberChoices }>(
      `reservations/requests/${request.id}/ticket-documents`,
    )
      .then(({ data }) => {
        if (active && Array.isArray(data)) {
          setNumberChoices(data);
          setDocuments(
            data.flatMap((row) => (row.document ? [row.document] : [])),
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [request.id]);
  const [passengerNames, setPassengerNames] = useState<Record<string, string>>(
    {},
  );
  const [airlineMarks, setAirlineMarks] = useState<
    Record<string, TicketLayoutAirline>
  >({});
  const [passengerGender, setPassengerGender] = useState<
    Record<string, 'M' | 'F' | null>
  >({});
  const [ticketFacts, setTicketFacts] = useState<
    Record<string, TicketDocumentFacts>
  >({});
  const [factsReady, setFactsReady] = useState<ReservationIntakeV1 | null>(
    null,
  );
  const [passengersReady, setPassengersReady] = useState('');
  const tickets = reservationTickets(
    request.snapshot,
    passengerNames,
    flightNumbers,
  ).map((ticket) => ({
    ...ticket,
    unbranded,
    ...(documents.find((doc) => doc.customerId === ticket.passengerId)
      ? {
          eTicketNumber: documents.find(
            (doc) => doc.customerId === ticket.passengerId,
          )!.number,
          issuedAt: documents.find(
            (doc) => doc.customerId === ticket.passengerId,
          )!.issuedAt,
        }
      : {}),
    gender: passengerGender[ticket.passengerId] ?? null,
    airlines: airlineMarks,
    offers: ticket.offers.map((offer) => ({
      ...offer,
      ...(offer.offerId ? ticketFacts[offer.offerId] : {}),
    })),
  }));
  useEffect(() => {
    let active = true;
    const base = getPublicApiBaseUrl();
    if (!base) {
      void Promise.resolve().then(() => {
        if (active) setFactsReady(request);
      });
      return;
    }
    const marksReady = readTicketAirlineMarks(
      reservationTickets(request.snapshot).flatMap((ticket) =>
        ticket.offers.map((offer) => offer.carrierName),
      ),
      (path) =>
        fetch(
          base +
            (path.startsWith('/master-data/') &&
            !path.startsWith('/master-data/selections/')
              ? path.replace(
                  '/master-data/',
                  `/master-data/selections/${salesContractId ? 'sales' : 'reservations'}/`,
                )
              : path),
          { credentials: 'include', cache: 'no-store' },
        ),
    ).then((marks) => {
      if (active) setAirlineMarks(marks);
    });
    void readTicketDocumentFacts(
      reservationTickets(request.snapshot).flatMap((ticket) => ticket.offers),
      (path) =>
        fetch(
          base +
            (path.startsWith('/master-data/') &&
            !path.startsWith('/master-data/selections/')
              ? path.replace(
                  '/master-data/',
                  `/master-data/selections/${salesContractId ? 'sales' : 'reservations'}/`,
                )
              : path),
          { credentials: 'include', cache: 'no-store' },
        ),
    ).then(async (facts) => {
      await marksReady;
      if (active) {
        setTicketFacts(facts);
        void Promise.resolve().then(() => {
          if (active) setFactsReady(request);
        });
      }
    });
    return () => {
      active = false;
    };
  }, [request, salesContractId]);
  const [selected, setSelected] = useState(tickets[0]?.passengerId ?? '');
  const [names, setNames] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [warning, setWarning] = useState('');
  useEffect(() => {
    let active = true;
    void travelRequest<{
      data: ReservationIntakeV1 & { workflow: TravelWorkflowStateV1 };
    }>(
      salesContractId
        ? `sales/contracts/${salesContractId}/travel-documents`
        : `reservations/requests/${request.id}/workflow`,
    )
      .then(({ data }) => {
        if (!active) return;
        if (data.snapshot) setCurrentRequest(data);
        setFlightNumbers(data.workflow.ticketFlightNumbers ?? {});
        setFlightNumbersReady(flightContextKey);
      })
      .catch((cause: unknown) => {
        if (active)
          setWarning(
            cause instanceof Error
              ? cause.message
              : 'دریافت شماره پرواز ناموفق بود.',
          );
      });
    return () => {
      active = false;
    };
  }, [
    request.id,
    salesContractId,
    flightContextKey,
    revision,
    suppliedRequest,
  ]);
  const printAll = false;
  const printDocument = '';
  const [downloading, setDownloading] = useState(false);
  const ticket = tickets.find((item) => item.passengerId === selected);
  const shared = usePublicDocumentLink(
    !unbranded && branding && documents.length
      ? '/reservations/requests/' +
          encodeURIComponent(request.id) +
          '/tickets/pdf?' +
          new URLSearchParams({
            ...(salesContractId ? { salesContractId } : {}),
          })
      : undefined,
    JSON.stringify([request.snapshot, documents, flightNumbers]),
  );
  const documentUrl = (passengerId: string) =>
    !unbranded
      ? shared?.documents?.find((item) => item.passengerId === passengerId)?.url
      : undefined;
  useEffect(() => {
    let active = true;
    const ids = [
      ...new Set(
        salesContractFlights(
          request.snapshot.serviceSelections,
          request.snapshot.ticketSelections ?? [],
        ).flatMap((item) => [item.originId, item.destinationId]),
      ),
    ];
    void Promise.all(
      ids.map(async (id) => {
        try {
          const { data } = await masterDataApi.detail(
            'cities',
            id,
            salesContractId ? 'sales' : 'reservations',
          );
          return [
            id,
            String(data.attributes.englishName || data.name),
          ] as const;
        } catch {
          return [id, '—'] as const;
        }
      }),
    ).then((entries) => {
      if (!active) return;
      setNames(Object.fromEntries(entries));
      if (entries.some(([, name]) => name === '—'))
        setWarning(
          'نام بعضی شهرها در دسترس نیست؛ پیش از ارسال خروجی بررسی کنید.',
        );
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [request, salesContractId]);
  useEffect(() => {
    let active = true;
    void passengerFilesRequest<PassengersResponse>(request.id, 'passengers')
      .then(({ data }) => {
        if (!active) return;
        setPassengerGender(
          Object.fromEntries(
            data.map((passenger) => [passenger.id, passenger.gender]),
          ),
        );
        setPassengerNames(
          Object.fromEntries(
            data.map((passenger) => [
              passenger.id,
              [
                passenger.passportFirstName?.trim(),
                passenger.passportLastName?.trim(),
              ]
                .filter(Boolean)
                .join(' ') || passenger.displayName,
            ]),
          ),
        );
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setPassengersReady(request.id);
      });
    return () => {
      active = false;
    };
  }, [request.id]);
  async function ensureNumbers(all: boolean) {
    const targets = all ? tickets : ticket ? [ticket] : [];
    const saved = [...documents];
    let written = false;
    for (const target of targets) {
      const existing = saved.find(
        (doc) => doc.customerId === target.passengerId,
      );
      const manual = manualNumbers[target.passengerId];
      if (existing && (manual === undefined || manual === existing.number))
        continue;
      const { data } = await travelRequest<{
        data: ReservationTicketDocumentV1;
      }>(`reservations/requests/${request.id}/ticket-documents`, {
        customerId: target.passengerId,
        ...(manual ? { number: manual } : {}),
        ...(existing ? { expectedNumber: existing.number } : {}),
      });
      written = true;
      const previous = saved.findIndex(
        (doc) => doc.customerId === data.customerId,
      );
      if (previous < 0) saved.push(data);
      else saved[previous] = data;
      flushSync(() => {
        setDocuments([...saved]);
        setManualNumbers((previous) => ({
          ...previous,
          [data.customerId]: data.number,
        }));
      });
    }
    return written;
  }
  async function registerNumber() {
    setIssuing(true);
    setWarning('');
    try {
      const written = await ensureNumbers(false);
      if (written) showActionResult('ثبت شماره بلیط', 'شماره بلیط ذخیره شد.');
      else
        showActionResult(
          'ثبت شماره بلیط',
          'شماره بلیط تغییری نکرده است.',
          'info',
        );
    } catch (error) {
      showActionFailure('ثبت شماره بلیط', error);
      setWarning(
        error instanceof Error ? error.message : 'ثبت شماره انجام نشد.',
      );
    } finally {
      setIssuing(false);
    }
  }
  async function download(all: boolean) {
    const passengerId = all ? '' : ticket?.passengerId;
    if (downloading || (!all && !passengerId)) return;
    setDownloading(true);
    setWarning('');
    try {
      await ensureNumbers(all);
      await downloadTicketPdf(request, unbranded, passengerId, salesContractId);
    } catch (error) {
      downloadFailed('دریافت بلیط', error);
      setWarning(
        error instanceof Error ? error.message : 'دریافت PDF بلیط انجام نشد.',
      );
    } finally {
      setDownloading(false);
    }
  }
  const name = (id: string) => names[id] || '—';
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent
          className="grid max-h-[90dvh] max-w-5xl grid-cols-1 grid-rows-[auto_minmax(0,1fr)] gap-2 overflow-hidden [&>[data-erp-close]]:grid [&>[data-erp-close]]:size-11 [&>[data-erp-close]]:place-items-center"
          dir="rtl"
        >
          <DialogTitle className="pe-10 text-base sm:text-lg">
            بلیط صادرشدهٔ قرارداد{' '}
            <bdi dir="ltr" className="inline-block max-w-full">
              {request.snapshot.contractNumber}
            </bdi>
          </DialogTitle>
          <div className="min-h-0 min-w-0 space-y-3 overflow-y-auto overscroll-contain px-1 pb-1">
            <DialogDescription className="mt-0">
              مسافر را انتخاب و فایل PDF را دریافت کنید.
            </DialogDescription>
            {tickets.length ? (
              <>
                <div
                  className="grid max-h-[min(14rem,32dvh)] grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-2 overflow-y-auto rounded-xl border border-border bg-muted/40 p-1.5"
                  role="group"
                  aria-label="انتخاب مسافر بلیط"
                >
                  {tickets.map((item) => (
                    <Button
                      key={item.passengerId}
                      type="button"
                      className="min-h-11 min-w-0 px-2 py-2 leading-5 whitespace-normal [overflow-wrap:anywhere]"
                      variant={
                        selected === item.passengerId ? 'primary' : 'outline'
                      }
                      aria-pressed={selected === item.passengerId}
                      onClick={() => setSelected(item.passengerId)}
                    >
                      {item.passengerName}
                    </Button>
                  ))}
                </div>
                {ticket && (
                  <div className="grid items-center gap-3 rounded-lg border border-border p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                    <span className="text-sm">E-Ticket No</span>
                    <input
                      aria-label="E-Ticket No"
                      dir="ltr"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="خودکار"
                      disabled={!canEdit || issuing}
                      className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2"
                      value={
                        manualNumbers[ticket.passengerId] ??
                        documents.find(
                          (doc) => doc.customerId === ticket.passengerId,
                        )?.number ??
                        ''
                      }
                      onChange={(event) =>
                        setManualNumbers({
                          ...manualNumbers,
                          [ticket.passengerId]: event.target.value
                            .replace(/[۰-۹]/g, (digit) =>
                              String(digit.charCodeAt(0) - 1776),
                            )
                            .replace(/[٠-٩]/g, (digit) =>
                              String(digit.charCodeAt(0) - 1632),
                            )
                            .replace(/[^0-9]/g, ''),
                        })
                      }
                    />
                    <Button
                      disabled={!canEdit || issuing || !numberChoices.length}
                      onClick={() => void registerNumber()}
                    >
                      {issuing ? 'در حال ثبت…' : 'ثبت شماره و تاریخ صدور'}
                    </Button>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Button
                    disabled={
                      !ready ||
                      flightNumbersReady !== flightContextKey ||
                      issuing ||
                      factsReady !== request ||
                      passengersReady !== request.id ||
                      downloading ||
                      !ticket
                    }
                    onClick={() => void download(false)}
                  >
                    {downloading ? 'در حال ساخت PDF…' : 'دانلود PDF این مسافر'}
                  </Button>
                  <Button
                    disabled={
                      !ready ||
                      flightNumbersReady !== flightContextKey ||
                      issuing ||
                      factsReady !== request ||
                      passengersReady !== request.id ||
                      downloading
                    }
                    onClick={() => void download(true)}
                  >
                    دانلود PDF همهٔ مسافران
                  </Button>
                </div>
                {warning ? (
                  <p role="status" className="text-sm text-amber-700">
                    {warning}
                  </p>
                ) : null}
                {ticket && (
                  <DocumentPreview>
                    <FlightTicketSheet
                      data={{
                        ...ticket,
                        unbranded,
                        publicDocumentUrl: documentUrl(ticket.passengerId),
                        gender: passengerGender[ticket.passengerId] ?? null,
                        airlines: airlineMarks,
                        ...(branding
                          ? {
                              branding: {
                                name: branding.name,
                                logo,
                                companyCode: branding.companyCode ?? '',
                              },
                            }
                          : {}),
                      }}
                      cityName={name}
                    />
                  </DocumentPreview>
                )}
              </>
            ) : (
              <p className="py-6">
                اطلاعات ذخیره‌شدهٔ پرواز و تخصیص آن به مسافر برای این درخواست
                موجود نیست. بلیط ساختگی تولید نمی‌شود.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {createPortal(
        <div data-reservation-ticket-print style={{ display: 'none' }}>
          <style media="print">
            {
              '@page {size: A4 portrait; margin:0} body > :not([data-reservation-ticket-print]){display:none!important} body{margin:0!important;padding:0!important;overflow:visible!important} [data-reservation-ticket-print]{display:block!important} [data-reservation-ticket-page]{break-after:page} [data-reservation-ticket-page]:last-child{break-after:auto}'
            }
          </style>
          {printDocument ? (
            <div dangerouslySetInnerHTML={{ __html: printDocument }} />
          ) : (
            (printAll ? tickets : ticket ? [ticket] : []).map((item) => (
              <div key={item.passengerId} data-reservation-ticket-page>
                <FlightTicketSheet
                  data={{
                    ...item,
                    unbranded,
                    publicDocumentUrl: documentUrl(item.passengerId),
                    ...(branding
                      ? {
                          branding: {
                            name: branding.name,
                            logo,
                            companyCode: branding.companyCode ?? '',
                          },
                        }
                      : {}),
                  }}
                  cityName={name}
                />
              </div>
            ))
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

export async function downloadTicketPdf(
  request: ReservationIntakeV1,
  unbranded: boolean,
  passengerId?: string,
  salesContractId?: string,
) {
  const parameters = new URLSearchParams();
  if (unbranded) parameters.set('unbranded', 'true');
  if (passengerId) parameters.set('passengerId', passengerId);
  if (salesContractId) parameters.set('salesContractId', salesContractId);
  const path = `/reservations/requests/${encodeURIComponent(request.id)}/tickets/pdf${parameters.size ? `?${parameters}` : ''}`;
  const send = () => fetch(path, { credentials: 'include', cache: 'no-store' });
  let response = await send();
  const base = getPublicApiBaseUrl();
  if (
    response.status === 401 &&
    base &&
    (await refreshAuthenticatedSession(base))
  )
    response = await send();
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.message || 'دریافت PDF بلیط انجام نشد.');
  }
  if (!response.headers.get('content-type')?.includes('application/pdf'))
    throw new Error('پاسخ سرور فایل PDF نیست؛ دوباره وارد حساب شوید.');
  saveOutputFiles(
    [
      {
        name: `tickets-${request.snapshot.contractNumber.replace(/[^A-Za-z0-9_-]/g, '_')}-${passengerId ? 'passenger' : 'all'}.pdf`,
        blob: await response.blob(),
      },
    ],
    { action: 'دریافت بلیط' },
  );
}
