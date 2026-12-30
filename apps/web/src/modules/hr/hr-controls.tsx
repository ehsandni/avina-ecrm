'use client';
import { useId, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  Eye,
  FilePenLine,
  FileText,
  Inbox,
  LoaderCircle,
  Trash2,
} from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Card } from '@/components/ui/surfaces';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/overlays';
import type { HrPreviewDataset } from './hr-preview-data';
import type { HrPreviewCell } from './hr-preview-data';
import { cellText, recordKey, subsetDataset } from './hr-data-utils';
import { reportCellText } from './hr-report-text';
import { hrStatusText, hrStatusTone } from './hr-presentation';
import { selectedHrDataset, useHrRowSelection } from './hr-row-selection';
import ui from './hr-unified.module.css';

export const HrButton = ({
  children,
  primary = false,
  variant,
  className,
  ...props
}: ButtonProps & { primary?: boolean }) => (
  <Button
    type="button"
    variant={variant ?? (primary ? 'primary' : 'outline')}
    className={cn(ui.button, className)}
    {...props}
  >
    {children}
  </Button>
);

export function HrStatus({ children }: { children: unknown }) {
  const label = hrStatusText(children);
  return (
    <span className={ui.status} data-tone={hrStatusTone(label)}>
      <span aria-hidden="true" />
      {label}
    </span>
  );
}

export function HrLoading({
  label = 'در حال دریافت اطلاعات…',
}: {
  label?: string;
}) {
  return (
    <div className={ui.loading} role="status">
      <LoaderCircle size={22} aria-hidden="true" className="animate-spin" />
      <span>{label}</span>
    </div>
  );
}

export function HrEmpty({
  title = 'هنوز رکوردی ثبت نشده است.',
  description = 'بازه و فیلترها را بررسی کنید یا یک رکورد جدید بسازید.',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className={ui.empty}>
      <span className={ui.emptyIcon}>
        <Inbox size={24} aria-hidden="true" />
      </span>
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}
export function HrPanel({
  title,
  children,
  actions,
  description,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  description?: string;
}) {
  const titleId = useId();
  return (
    <Card className={ui.panel} role="region" aria-labelledby={titleId}>
      <header className={ui.panelHeader}>
        <div>
          <h2 id={titleId}>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        {actions}
      </header>
      <div className={ui.panelContent}>{children}</div>
    </Card>
  );
}
export function HrTabs({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <nav className={ui.tabs} aria-label={label}>
      {items.map((item) => (
        <button
          type="button"
          aria-current={item.id === value ? 'page' : undefined}
          className={item.id === value ? ui.activeTab : ''}
          key={item.id}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
export function HrRangeBar({
  actions,
  children,
}: {
  initialRange?: { from: string; to: string };
  onApply: (from: string, to: string) => void;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className={ui.rangePanel} aria-label="ابزارهای فهرست">
      {children ? <div className={ui.rangeFilters}>{children}</div> : null}
      {actions ? <div className={ui.actions}>{actions}</div> : null}
    </section>
  );
}
export function HrTable({
  data,
  onOpen,
  onEdit,
  onDelete,
  onAssess,
  rowActions,
  empty = 'رکوردی مطابق این فیلترها وجود ندارد.',
  showPagination = true,
  busy = false,
  selectedIds,
  onSelectionChange,
  showOpenButton = false,
  showSelection = true,
  pinEmployeeColumns = false,
  phoneSummary,
  unreadIds,
}: {
  data: HrPreviewDataset;
  onOpen?: (index: number) => void;
  onEdit?: (index: number) => void;
  onDelete?: (index: number) => void;
  onAssess?: (index: number) => void;
  rowActions?: (index: number) => ReactNode;
  empty?: string;
  showPagination?: boolean;
  busy?: boolean;
  selectedIds?: ReadonlySet<string>;
  onSelectionChange?: (ids: ReadonlySet<string>) => void;
  showOpenButton?: boolean;
  showSelection?: boolean;
  pinEmployeeColumns?: boolean;
  /** Additional fields to keep beside the name and code in the handset overview. */
  phoneSummary?: readonly string[];
  unreadIds?: ReadonlySet<string>;
}) {
  const localSelection = useHrRowSelection(data.columns.join('|'));
  const selected = selectedIds ?? localSelection.selectedIds;
  const select = onSelectionChange ?? localSelection.onSelectionChange;
  const exportSelection = selectedHrDataset(data, selected);
  const hasActions =
    (onOpen && showOpenButton) || onEdit || onDelete || onAssess || rowActions;
  const [page, setPage] = useState(0);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(data.rows.length / 20) - 1),
  );
  const start = currentPage * 20;
  const visibleIds = data.rows
    .slice(start, start + 20)
    .map((_, offset) => recordKey(data, start + offset));
  const allSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const toggle = (ids: string[], checked: boolean) => {
    const next = new Set(selected);
    ids.forEach((id) => {
      if (checked) next.add(id);
      else next.delete(id);
    });
    select(next);
  };
  return (
    <>
      {!onSelectionChange && selected.size > 0 ? (
        <div className={ui.actions}>
          <HrSelectionSummary
            count={exportSelection.rows.length}
            onClear={() => select(new Set())}
          />
          <HrExportButton data={exportSelection} name="hr-selected-records" />
          <HrPdfButton data={exportSelection} title="رکوردهای انتخاب‌شده" />
        </div>
      ) : null}
      <div
        className={ui.tableScroll}
        tabIndex={0}
        role="region"
        aria-label="جدول رکوردها"
        aria-busy={busy}
      >
        <table
          className={ui.table}
          data-phone-records={phoneSummary ? 'hr' : undefined}
          data-pin-employee={pinEmployeeColumns || undefined}
          data-selection={showSelection || undefined}
        >
          <thead>
            <tr>
              {showSelection ? (
                <th scope="col" className={ui.selectionCell}>
                  <label className="contents">
                    <input
                      type="checkbox"
                      aria-label="انتخاب همه رکوردهای این صفحه"
                      checked={allSelected}
                      disabled={busy || !visibleIds.length}
                      onChange={(e) => toggle(visibleIds, e.target.checked)}
                    />
                    {phoneSummary ? (
                      <span
                        className="hidden"
                        data-phone-label=""
                        aria-hidden="true"
                      >
                        انتخاب همه رکوردهای این صفحه
                      </span>
                    ) : null}
                  </label>
                </th>
              ) : null}
              {data.columns.map((column, i) => (
                <th
                  scope="col"
                  key={`${i}-${column}`}
                  className={
                    pinEmployeeColumns && i < 2
                      ? i === 0
                        ? ui.pinnedPersonnel
                        : ui.pinnedEmployee
                      : undefined
                  }
                >
                  {column}
                </th>
              ))}
              {hasActions ? (
                <th scope="col" className={ui.operationCell}>
                  عملیات
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {data.rows.slice(start, start + 20).map((row, offset) => {
              const index = start + offset;
              const rowKey = recordKey(data, index);
              const expanded = !!phoneSummary && expandedKey === rowKey;
              return (
                <tr
                  key={rowKey || index}
                  data-phone-expanded={expanded || undefined}
                  data-unread={
                    unreadIds?.has(recordKey(data, index)) || undefined
                  }
                  data-attendance-inactive={
                    data.inactiveRecordIds?.includes(recordKey(data, index)) ||
                    undefined
                  }
                >
                  {showSelection ? (
                    <td className={ui.selectionCell}>
                      <label className="contents">
                        <input
                          type="checkbox"
                          aria-label={`انتخاب ${cellText(row[1]) || cellText(row[0])}`}
                          checked={selected.has(recordKey(data, index))}
                          disabled={busy}
                          onChange={(e) =>
                            toggle([recordKey(data, index)], e.target.checked)
                          }
                        />
                      </label>
                    </td>
                  ) : null}
                  {data.columns.map((column, col) => (
                    <td
                      key={`${column}-${col}`}
                      data-phone-more={
                        (phoneSummary &&
                          col > 1 &&
                          !phoneSummary.includes(column)) ||
                        undefined
                      }
                      className={cn(
                        col === 1 && ui.primaryCell,
                        pinEmployeeColumns &&
                          col < 2 &&
                          (col === 0 ? ui.pinnedPersonnel : ui.pinnedEmployee),
                      )}
                    >
                      {phoneSummary && col !== 1 ? (
                        <span
                          className="hidden"
                          data-phone-label=""
                          aria-hidden="true"
                        >
                          {column}
                        </span>
                      ) : null}
                      {col === 1 && onOpen ? (
                        <button
                          className={ui.link}
                          type="button"
                          onClick={() => onOpen(index)}
                        >
                          {reportCellText(row[col] ?? '') || 'مشاهده پرونده'}
                        </button>
                      ) : column === 'وضعیت' ? (
                        <HrStatus>{cellText(row[col])}</HrStatus>
                      ) : (
                        <HrCellValue cell={row[col]} />
                      )}
                      {phoneSummary && col === 1 ? (
                        <button
                          className="hidden"
                          type="button"
                          data-phone-record-toggle=""
                          aria-expanded={expanded}
                          aria-label={`${expanded ? 'بستن جزئیات' : 'مشاهده جزئیات'} ${cellText(row[1])}`}
                          onClick={() =>
                            setExpandedKey(expanded ? null : rowKey)
                          }
                        >
                          <ChevronDown aria-hidden="true" size={18} />
                        </button>
                      ) : null}
                    </td>
                  ))}
                  {hasActions ? (
                    <td className={ui.operationCell}>
                      <div className={ui.rowActions}>
                        {rowActions?.(index)}
                        {onAssess ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`ارزیابی ${cellText(row[1]) || cellText(row[0])}`}
                            title="ارزیابی متقاضی"
                            disabled={busy}
                            onClick={() => onAssess(index)}
                          >
                            <ClipboardCheck
                              className="size-4"
                              aria-hidden="true"
                            />{' '}
                            ارزیابی
                          </Button>
                        ) : null}
                        {onOpen && showOpenButton ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`مشاهده ${cellText(row[1]) || cellText(row[0])}`}
                            disabled={busy}
                            onClick={() => onOpen(index)}
                          >
                            <Eye className="size-4" aria-hidden="true" /> مشاهده
                          </Button>
                        ) : null}
                        {onEdit ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`ویرایش ${cellText(row[1]) || cellText(row[0])}`}
                            disabled={busy}
                            onClick={() => onEdit(index)}
                          >
                            <FilePenLine
                              className="size-4"
                              aria-hidden="true"
                            />
                            ویرایش
                          </Button>
                        ) : null}
                        {onDelete ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`حذف ${cellText(row[1]) || cellText(row[0])}`}
                            disabled={busy}
                            onClick={() => onDelete(index)}
                          >
                            <Trash2 className="size-4" aria-hidden="true" /> حذف
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!data.rows.length ? (
          busy ? (
            <HrLoading />
          ) : (
            <HrEmpty
              title={empty}
              description="با تغییر جست‌وجو یا فیلترها، دوباره بررسی کنید."
            />
          )
        ) : null}
      </div>
      {showPagination ? (
        <footer className={ui.pagination}>
          <span>{data.rows.length.toLocaleString('fa-IR')} رکورد</span>
          {data.rows.length > 20 ? (
            <>
              <HrButton
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronRight size={16} aria-hidden="true" /> قبلی
              </HrButton>
              <span>صفحه {(currentPage + 1).toLocaleString('fa-IR')}</span>
              <HrButton
                disabled={start + 20 >= data.rows.length}
                onClick={() => setPage(currentPage + 1)}
              >
                بعدی <ChevronLeft size={16} aria-hidden="true" />
              </HrButton>
            </>
          ) : null}
        </footer>
      ) : null}
    </>
  );
}
export function HrConfirmDelete({
  title,
  onClose,
  onConfirm,
  chartOnly = false,
}: {
  title: string;
  chartOnly?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent dir="rtl" className={ui.confirmDialog}>
        <DialogTitle>حذف {title}</DialogTitle>
        <DialogDescription>
          {chartOnly
            ? 'این گره از چارت کنار گذاشته می‌شود.'
            : 'این رکورد از فهرست‌های فعال و گزارش‌ها کنار گذاشته می‌شود. سابقه تغییر برای پیگیری حفظ خواهد شد.'}
        </DialogDescription>
        {error ? <p role="alert">{error}</p> : null}
        <div className={ui.actions}>
          <HrButton disabled={busy} onClick={onClose}>
            انصراف
          </HrButton>
          <HrButton
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } catch (e) {
                setError(e instanceof Error ? e.message : 'حذف انجام نشد.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'در حال حذف…' : 'حذف رکورد'}
          </HrButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
export function HrExportButton({
  data: inputData,
  name,
}: {
  data: HrPreviewDataset;
  name: string;
}) {
  const data = subsetDataset(
    inputData,
    inputData.rows
      .map((_, index) => index)
      .filter(
        (index) =>
          !inputData.inactiveRecordIds?.includes(recordKey(inputData, index)),
      ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <HrButton
        disabled={busy || !data.rows.length}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            const { downloadHrXlsx } = await import('./hr-xlsx');
            await downloadHrXlsx(`${name}.xlsx`, [
              data.columns,
              ...data.rows.map((row) => row.map(reportCellText)),
            ]);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'خروجی انجام نشد.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Download size={15} /> خروجی اکسل
      </HrButton>
      {error ? <span role="alert">{error}</span> : null}
    </>
  );
}

export function HrPdfButton({
  data: inputData,
  title,
  disabled = false,
}: {
  data: HrPreviewDataset;
  title: string;
  disabled?: boolean;
}) {
  const data = subsetDataset(
    inputData,
    inputData.rows
      .map((_, index) => index)
      .filter(
        (index) =>
          !inputData.inactiveRecordIds?.includes(recordKey(inputData, index)),
      ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <HrButton
        disabled={busy || disabled || !data.rows.length}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            const { downloadSectionPdf } = await import('./section-report-pdf');
            await downloadSectionPdf(title, [{ id: 'report', title, data }]);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'گزارش آماده نشد.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <FileText size={15} aria-hidden="true" /> گزارش PDF
      </HrButton>
      {error ? <span role="alert">{error}</span> : null}
    </>
  );
}

export function HrSelectionSummary({
  count,
  onClear,
}: {
  count: number;
  onClear: () => void;
}) {
  if (!count) return null;
  return (
    <div className={ui.selectionSummary}>
      <span aria-live="polite">
        {`${count.toLocaleString('fa-IR')} رکورد انتخاب‌شده`}
      </span>
      <HrButton variant="ghost" size="sm" onClick={onClear}>
        لغو انتخاب
      </HrButton>
    </div>
  );
}

function HrCellValue({ cell }: { cell: HrPreviewCell | undefined }) {
  if (typeof cell === 'object' && cell.lines)
    return cell.lines.map((line, index) => (
      <span
        key={index}
        className={index ? 'block text-red-700 dark:text-red-400' : 'block'}
      >
        {line}
      </span>
    ));
  return reportCellText(cell ?? '');
}
