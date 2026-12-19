'use client';
import { roomChildCounts } from '../model/reservation-form';
import { reservationDirectionLabel } from '../model/reservation-direction-label';
import { sharedHotelSupplierTables } from '../model/shared-hotel-supplier-tables';
import { sharedHotelSupplierScopes } from '../model/shared-hotel-supplier-form';
import { supplierPassengerWidths } from '../model/supplier-form-layout';
import { SupplierPriceTable } from './supplier-price-table';
import { reservationHotelStays } from '@nora/contracts';
import { VoucherFormSheet } from './voucher-form-sheet';

import { loadOutputReferences } from '../model/output-references';
import { getPublicApiBaseUrl } from '@/lib/environment';

import { reservationFormFooterHtml } from '../model/reservation-form-footer';
import Image from '@/i18n/image';
import { voucherFormData, supplierFormData } from '../model/voucher-settings';
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { MasterDataResource } from '@nora/contracts';
import { salesContractFlights } from '@nora/contracts';
import { masterDataApi } from '@/modules/master-data/api/client';
import {
  reservationPassengerPages,
  reservationRoomAppendices,
  type ReservationFormIntake,
  type ReservationFormReferences,
} from '../model/reservation-form';
import styles from './reservation-form-sheet.module.css';
export function useReservationFormReferences(
  intake: ReservationFormIntake,
  active: boolean,
  salesContractId?: string,
  finance = false,
) {
  const [loaded, setLoaded] = useState<{
    key: string;
    references: ReservationFormReferences;
    failed: boolean;
  }>();
  const referenceSnapshot =
    intake.workflow?.supplierFormSettings?.sharedHotelBroker === true
      ? (intake.supplierHotelSourceSnapshot ?? intake.snapshot)
      : intake.snapshot;
  const hotels = reservationHotelStays(referenceSnapshot).map(
    (stay) => stay.hotel,
  );
  const flights = salesContractFlights(
    intake.snapshot.serviceSelections,
    intake.snapshot.ticketSelections ?? [],
  );
  const entries = [
    ...(intake.contractDetails
      ? [
          ['cities', intake.contractDetails.originId],
          ['cities', intake.contractDetails.destinationId],
        ]
      : []),
    ...hotels.flatMap((hotel) => [
      ['cities', hotel.cityId],
      ['hotels', hotel.hotelId],
      ...(hotel.roomTypeId ? [['room-types', hotel.roomTypeId]] : []),
      ...(hotel.rooms ?? [])
        .filter((r) => r.roomTypeId)
        .map((r) => ['room-types', r.roomTypeId]),
      ...(hotel.mealServiceId ? [['meal-services', hotel.mealServiceId]] : []),
    ]),
    ...(!hotels.length && flights[0]?.destinationId
      ? [['cities', flights[0].destinationId]]
      : []),
    ...flights.map((f) => ['airline-name', f.carrierNameSnapshot]),
  ].filter((entry): entry is string[] => !!entry);
  const key = JSON.stringify({ entries, requestId: intake.id, finance });
  useEffect(() => {
    if (!active) return;
    let live = true;
    const requested = (
      JSON.parse(key) as { entries: [MasterDataResource, string][] }
    ).entries;
    void Promise.all(
      requested.map(async ([resource, id]) => {
        try {
          if (resource === ('airline-name' as MasterDataResource)) {
            const result = await masterDataApi.list(
              'airlines',
              {
                search: id,
                status: 'all',
                sortBy: 'name',
                sortDirection: 'asc',
                page: 1,
                pageSize: 100,
              },
              salesContractId ? 'sales' : finance ? 'finance' : 'reservations',
            );
            const data = result.data.find((record) =>
              [record.name, record.attributes.englishName].includes(id),
            );
            return { id, data };
          }
          const { data } = await masterDataApi.detail(
            resource,
            id,
            salesContractId ? 'sales' : finance ? 'finance' : 'reservations',
          );
          return { id, data };
        } catch {
          return { id, data: undefined };
        }
      }),
    ).then(async (results) => {
      const extra = await loadOutputReferences(async (path) => {
        if (finance && path.includes('/voucher-brokers?'))
          path = '/master-data/brokers?' + path.split('?')[1];
        const response = await fetch(
          getPublicApiBaseUrl() +
            (path.startsWith('/master-data/')
              ? path.replace(
                  '/master-data/',
                  `/master-data/selections/${salesContractId ? 'sales' : finance ? 'finance' : 'reservations'}/`,
                )
              : path),
          {
            credentials: 'include',
            cache: 'no-store',
          },
        );
        return response.ok ? response.json() : {};
      }, intake.id).catch(() => ({}));
      if (live)
        setLoaded({
          key,
          references: {
            ...extra,
            ...Object.fromEntries(
              results.flatMap((result) =>
                result.data ? [[result.id, result.data]] : [],
              ),
            ),
          },
          failed: results.some((result) => !result.data),
        });
    });
    return () => {
      live = false;
    };
  }, [key, active, intake.id, salesContractId, finance]);
  return {
    references: loaded?.key === key ? loaded.references : {},
    ready: !active || loaded?.key === key,
    failed: loaded?.key === key && loaded.failed,
  };
}
function Heading({
  number,
  title,
  note,
}: {
  number: string;
  title: string;
  note: string;
}) {
  return (
    <div className={styles.heading}>
      <b>{number}</b>
      <strong>{title}</strong>
      <span>{note}</span>
    </div>
  );
}
const subscribeOrigin = () => () => {};
const browserOrigin = () => window.location.origin;
const serverOrigin = () => '';
function PageFlow({
  voucher,
  children,
}: {
  voucher: boolean;
  children: ReactNode;
}) {
  return voucher ? (
    <>{children}</>
  ) : (
    <table className={styles.pagination}>
      <tbody>
        <tr>
          <td>{children}</td>
        </tr>
      </tbody>
      <tfoot>
        <tr>
          <td>&nbsp;</td>
        </tr>
      </tfoot>
    </table>
  );
}
export function ReservationFormSheet({
  intake,
  logo,
  references = {},
  voucher = false,
  publicDocumentUrl,
}: {
  intake: ReservationFormIntake;
  logo: string;
  references?: ReservationFormReferences;
  voucher?: boolean;
  publicDocumentUrl?: string | undefined;
}) {
  const data = voucher
    ? voucherFormData(intake, references)
    : supplierFormData(intake, references);
  const settings = voucher
    ? intake.workflow.voucherSettings
    : intake.workflow.supplierFormSettings;
  const origin = useSyncExternalStore(
    subscribeOrigin,
    browserOrigin,
    serverOrigin,
  );
  const pages = voucher
    ? reservationPassengerPages(
        data.passengers,
        settings
          ? Math.max(
              6,
              8 - Math.ceil(Object.values(settings.text).join('').length / 350),
            )
          : 10,
      )
    : [data.passengers];
  const roomAppendices =
    voucher && (!settings || settings.flags.hotel)
      ? reservationRoomAppendices(data.roomBreakdown)
      : [];
  const pageCount = pages.length + roomAppendices.length;
  if (voucher)
    return (
      <VoucherFormSheet
        intake={intake}
        logo={logo}
        references={references}
        voucher
        publicDocumentUrl={publicDocumentUrl}
      />
    );
  return (
    <div
      className={`${styles.document} ${!voucher ? styles.supplierDocument : ''}`}
    >
      <PageFlow voucher={voucher}>
        {pages.map((people, page) => {
          let sectionNumber = 0;
          const number = (original: string) =>
            voucher ? original : String(++sectionNumber).padStart(2, '0');
          const first = pages
            .slice(0, page)
            .reduce((total, items) => total + items.length, 0);
          return (
            <article
              key={page}
              className={`${styles.page} ${!voucher ? styles.supplierPage : ''}`}
              dir="ltr"
              lang="en"
              translate="no"
              data-reservation-form-page
            >
              <header
                className={
                  settings?.flags.withLetterhead === false
                    ? styles.plainHeader
                    : styles.header
                }
              >
                <div>
                  <h1>
                    {voucher
                      ? 'HOTEL VOUCHER'
                      : intake.supplierDocumentKind &&
                          intake.supplierDocumentKind !== 'HOTEL'
                        ? 'TRANSFER FORM'
                        : 'RESERVATION FORM'}
                  </h1>
                  <p>TRAVEL SERVICES / HOTEL / TRANSFER / TOUR LEADER</p>
                </div>
                <div
                  className={`${styles.brand} ${intake.workflow.branding?.kind === 'OWN' && intake.workflow.branding.companyCode === 'JAHAN_BASTAN' ? styles.jahanBrand : ''}`}
                >
                  {logo && settings?.flags.withLetterhead !== false && (
                    <Image
                      className={
                        intake.workflow.branding?.kind === 'OWN'
                          ? intake.workflow.branding.companyCode ===
                            'JAHAN_BASTAN'
                            ? styles.jahanLogo
                            : intake.workflow.branding.companyCode ===
                                'GHESATI_RO'
                              ? styles.ghesatiLogo
                              : styles.logo
                          : styles.agencyLogo
                      }
                      src={
                        logo === '/brand/niyayesh-seir-full.png'
                          ? '/brand/niyayesh.png'
                          : logo
                      }
                      alt={data.brand}
                      width={196}
                      height={64}
                      unoptimized
                    />
                  )}
                </div>
              </header>
              <div
                className={`${styles.meta} ${!voucher ? styles.reservationMeta : ''}`}
              >
                {[
                  ['CONTRACT NO.', data.request],
                  ['SUPPLIER', data.supplier],

                  [voucher ? 'BOOKING DATE' : 'DATE OF ISSUE', data.issueDate],
                  ['SERVICES', data.services],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className={
                      label === 'ROOMS / NIGHTS'
                        ? styles.roomsNights
                        : undefined
                    }
                  >
                    <span>{label}</span>
                    <b dir="auto">{value}</b>
                  </div>
                ))}
              </div>
              {(!settings || settings.flags.hotel) &&
                !voucher &&
                sharedHotelSupplierTables(intake, references).map((section) => (
                  <div key={section.title}>
                    <Heading
                      number={number(section.code)}
                      title={section.title}
                      note={section.note}
                    />
                    <table className={`${styles.table} ${styles.sharedHotels}`}>
                      <colgroup>
                        {section.widths.map((width, index) => (
                          <col key={index} style={{ width: `${width}%` }} />
                        ))}
                      </colgroup>
                      <thead>
                        <tr>
                          {section.headers.map((header) => (
                            <th key={header}>{header}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {section.rows.map((row, i) => (
                          <tr key={i}>
                            {row.map((value, j) => (
                              <td key={j} dir="auto">
                                {value}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              {(!settings || settings.flags.hotel) &&
                (voucher
                  ? [intake]
                  : sharedHotelSupplierScopes(intake).length > 1
                    ? []
                    : [intake]
                ).map((hotelIntake) => {
                  const data = voucher
                    ? voucherFormData(hotelIntake, references)
                    : supplierFormData(hotelIntake, references);
                  return (
                    <div key={hotelIntake.hotelStayKey ?? 'primary'}>
                      <Heading
                        number={number('03')}
                        title="HOTEL INFORMATION"
                        note="Accommodation"
                      />
                      <table
                        className={`${styles.table} ${styles.hotelInformation}`}
                      >
                        <colgroup>
                          <col
                            style={{
                              width: data.roomBreakdown.length ? '54%' : '34%',
                            }}
                          />
                          <col style={{ width: '19%' }} />
                          <col style={{ width: '12%' }} />
                          <col style={{ width: '15%' }} />
                          {!data.roomBreakdown.length && (
                            <col style={{ width: '20%' }} />
                          )}
                        </colgroup>
                        <thead>
                          <tr>
                            {[
                              'HOTEL',
                              'CITY',
                              'STAR',
                              'SERVICE',
                              ...(!data.roomBreakdown.length
                                ? ['ROOM TYPE']
                                : []),
                            ].map((t) => (
                              <th key={t}>{t}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td dir="auto">{data.hotel}</td>
                            <td dir="auto">{data.destination}</td>
                            <td>{data.stars}</td>
                            <td dir="auto">{data.meal}</td>
                            {!data.roomBreakdown.length && (
                              <td dir="auto">{data.roomType}</td>
                            )}
                          </tr>
                        </tbody>
                      </table>
                      {data.roomBreakdown.length ? (
                        <table
                          className={`${styles.table} ${styles.roomBreakdown}`}
                        >
                          <caption>ROOM QUANTITIES BY TYPE</caption>
                          <thead>
                            <tr>
                              {[
                                'ROOM',
                                'ROOM TYPE',
                                'ADULTS',
                                'CHILDREN 2-6',
                                'CHILDREN 6-12',
                                'GUESTS',
                              ].map((t) => (
                                <th key={t}>{t}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {data.roomBreakdown
                              .slice(0, voucher ? 4 : undefined)
                              .map((r) => (
                                <tr key={r.ordinal}>
                                  <td>{r.ordinal}</td>
                                  <td dir="auto">{r.roomType}</td>
                                  <td>{r.adults}</td>
                                  <td>
                                    {roomChildCounts(r.childAges).twoToSix}
                                  </td>
                                  <td>
                                    {roomChildCounts(r.childAges).sixToTwelve}
                                  </td>
                                  <td>{r.adults + r.childAges.length}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      ) : null}
                      <table className={styles.table}>
                        <tbody>
                          <tr>
                            <th>CHECK-IN</th>
                            <td>{data.checkIn}</td>
                            <th>CHECK-OUT</th>
                            <td>{data.checkOut}</td>
                          </tr>
                        </tbody>
                      </table>
                      {!voucher &&
                        sharedHotelSupplierScopes(intake).length > 1 && (
                          <SupplierPriceTable
                            intake={hotelIntake}
                            number={number('06')}
                          />
                        )}
                    </div>
                  );
                })}
              {intake.snapshot.serviceSelections.some(
                (s) => s.kind === 'TRANSFER',
              ) && (
                <>
                  <Heading
                    number={number('03A')}
                    title="FLIGHT INFORMATION"
                    note="Arrival & departure"
                  />
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        {['DIRECTION', 'AIRLINE', 'FLIGHT', 'DATE', 'TIME'].map(
                          (label) => (
                            <th key={label}>{label}</th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {data.flights.map((flight) => (
                        <tr key={flight.leg}>
                          <td>{reservationDirectionLabel(flight.leg)}</td>
                          <td dir="auto">{flight.airline}</td>
                          <td>{flight.number}</td>
                          <td>{flight.date}</td>
                          <td>{flight.time}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
              <Heading
                number={number('04')}
                title="TOUR SERVICES"
                note="Leader & excursion"
              />
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>TRANSFER</th>
                    <th>TOUR LEADER</th>
                    <th>EXCURSION</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      {reservationDirectionLabel(data.transfer)}
                      {voucher && (
                        <>
                          {' '}
                          · Board: {settings?.text.transferBoard?.trim() || '-'}
                        </>
                      )}
                    </td>
                    <td dir="auto">{data.leader}</td>
                    <td dir="auto">{data.excursion}</td>
                  </tr>
                </tbody>
              </table>
              <Heading
                number={number('05')}
                title="PASSENGERS"
                note="Passenger services"
              />
              <table className={`${styles.table} ${styles.passengers}`}>
                <colgroup>
                  {supplierPassengerWidths.map((width, index) => (
                    <col key={index} style={{ width: `${width}%` }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>SURNAME / NAME</th>
                    <th>SEX</th>
                    <th>AGE RATE</th>
                    {!voucher &&
                      [
                        'FLIGHT OUT',
                        'FLIGHT BACK',
                        'CHECK-IN',
                        'CHECK-OUT',
                        'TRF IN',
                        'TRF OUT',
                      ].map((label) => <th key={label}>{label}</th>)}
                    {voucher &&
                      data.passengers.some((p) => p.checkIn !== undefined) && (
                        <>
                          <th>CHECK-IN</th>
                          <th>CHECK-OUT</th>
                        </>
                      )}
                  </tr>
                </thead>
                <tbody>
                  {people.length ? (
                    people.map((p, i) => (
                      <tr key={p.id}>
                        <td>{String(first + i + 1).padStart(2, '0')}</td>
                        <td dir="auto">{p.name}</td>
                        <td>{p.sex}</td>
                        <td>{p.age}</td>
                        {!voucher && (
                          <>
                            <td>{p.outboundFlight ? '✓' : '-'}</td>
                            <td>{p.returnFlight ? '✓' : '-'}</td>
                            <td
                              className={
                                p.differentStay
                                  ? styles.differentStay
                                  : undefined
                              }
                            >
                              {p.checkIn ?? '-'}
                            </td>
                            <td
                              className={
                                p.differentStay
                                  ? styles.differentStay
                                  : undefined
                              }
                            >
                              {p.checkOut ?? '-'}
                            </td>
                            <td>{p.outboundTransfer ? '✓' : '-'}</td>
                            <td>{p.returnTransfer ? '✓' : '-'}</td>
                          </>
                        )}
                        {voucher &&
                          data.passengers.some(
                            (p) => p.checkIn !== undefined,
                          ) && (
                            <>
                              <td>{p.checkIn ?? '—'}</td>
                              <td>{p.checkOut ?? '—'}</td>
                            </>
                          )}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={10}>
                        {data.contractPartyName
                          ? `CONTRACT PARTY: ${data.contractPartyName}`
                          : '-'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {!voucher && sharedHotelSupplierScopes(intake).length < 2 && (
                <SupplierPriceTable intake={intake} number={number('06')} />
              )}
              <Heading
                number={number(voucher ? '06' : '07')}
                title="NOTICE"
                note="Notes & confirmation"
              />
              <div className={voucher ? styles.voucherClosing : undefined}>
                <div className={styles.notice}>
                  <span>SPECIAL REQUESTS / REMARKS</span>
                  <p dir="auto">{data.notes || '\u00a0'}</p>
                  <div />
                </div>
                {voucher && (
                  <div className={styles.stamp}>
                    <strong>STAMP</strong>
                  </div>
                )}
              </div>
              {voucher && (
                <footer className={styles.footer}>
                  {
                    <div
                      data-reservation-footer
                      dangerouslySetInnerHTML={{
                        __html: reservationFormFooterHtml(
                          intake.id,
                          origin,
                          intake.workflow.branding?.companyCode,
                          data.brand,
                          publicDocumentUrl,
                        ),
                      }}
                    />
                  }
                  <div>
                    <span>{''}</span>
                  </div>
                  <b>{voucher ? `${page + 1} / ${pageCount}` : ''}</b>
                </footer>
              )}
            </article>
          );
        })}
      </PageFlow>
      {!voucher && (
        <footer className={`${styles.footer} ${styles.supplierFooter}`}>
          <div
            data-reservation-footer
            dangerouslySetInnerHTML={{
              __html: reservationFormFooterHtml(
                intake.id,
                origin,
                intake.workflow.branding?.companyCode,
                data.brand,
                publicDocumentUrl,
              ),
            }}
          />
        </footer>
      )}
      {roomAppendices.map((rooms, index) => (
        <article
          className={`${styles.page} ${!voucher ? styles.supplierPage : ''}`}
          key={`rooms-${index}`}
          dir="ltr"
          data-reservation-form-page
        >
          <header className={styles.header}>
            <h1>ROOM DETAILS</h1>
          </header>
          <p>
            {data.request} · {data.hotel} · {data.checkIn} / {data.checkOut}
          </p>
          <table className={styles.table}>
            <thead>
              <tr>
                {[
                  'ROOM',
                  'ROOM TYPE',
                  'ADULTS',
                  'CHILDREN 2-6',
                  'CHILDREN 6-12',
                  'GUESTS',
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.ordinal}>
                  <td>{r.ordinal}</td>
                  <td dir="auto">{r.roomType}</td>
                  <td>{r.adults}</td>
                  <td>{roomChildCounts(r.childAges).twoToSix}</td>
                  <td>{roomChildCounts(r.childAges).sixToTwelve}</td>
                  <td>{r.adults + r.childAges.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <footer className={styles.footer}>
            <b>
              {pages.length + index + 1} / {pageCount}
            </b>
          </footer>
        </article>
      ))}
    </div>
  );
}
