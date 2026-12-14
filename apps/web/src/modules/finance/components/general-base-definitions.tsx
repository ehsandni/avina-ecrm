'use client';
import { useState, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  generalBaseFields,
  type GeneralBaseField,
  type GeneralBaseKind,
  type AccountingConfigurationV1,
  type AccountingSnapshotV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { generalBasePrefix, generalBasePages } from '../general-base-routes';
type Run = <T>(
  action: string,
  payload: Record<string, unknown>,
  version?: number,
) => Promise<T | undefined>;
export function GeneralDefinitions({
  kind,
  book,
  list,
  run,
  canSave,
}: {
  kind: GeneralBaseKind;
  book: AccountingSnapshotV1;
  list: boolean;
  run: Run;
  canSave: boolean;
}) {
  const params = useSearchParams(),
    router = useRouter(),
    id = params.get('recordId'),
    rows = book.configurations.filter((r) => r.kind === kind);
  const existing = rows.find((row) => row.id === id);
  const [search, setSearch] = useState(''),
    [title, setTitle] = useState(existing?.title ?? ''),
    [code, setCode] = useState(existing?.code ?? ''),
    [english, setEnglish] = useState(existing?.titleEn ?? ''),
    [note, setNote] = useState(existing?.description ?? ''),
    [active, setActive] = useState(existing?.active ?? true),
    [notes, setNotes] = useState(false),
    [busy, setBusy] = useState(false);
  const [attrs, setAttrs] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(existing?.attributes ?? {})
        .filter(([, v]) => typeof v === 'string')
        .map(([k, v]) => [k, String(v)]),
    ),
  );
  const [members, setMembers] = useState<string[]>(() =>
    Array.isArray(existing?.attributes.members)
      ? (existing.attributes.members as string[])
      : [],
  );
  const pending = useRef(false);
  const fields: readonly GeneralBaseField[] = generalBaseFields[kind];
  const edit = (key: string, value: string) => {
    setAttrs((a) => ({ ...a, [key]: value }));
    if (key === 'entity') {
      setMembers([]);
      setAttrs((a) => ({ ...a, parentId: '' }));
    }
  };
  const hasCode = ['cost-centers', 'projects', 'funds'].includes(kind);
  const available =
    attrs.entity === 'حساب معین'
      ? book.accounts.filter((a) => a.level === 'SUBSIDIARY')
      : attrs.entity === 'حساب تفصیلی'
        ? book.details
        : book.configurations.filter(
            (r) =>
              r.kind ===
              (attrs.entity === 'پروژه' ? 'projects' : 'cost-centers'),
          );
  function go(target: string, id?: string) {
    const q = new URLSearchParams({ bookId: book.book.id });
    if (id) q.set('recordId', id);
    router.push('/finance/accounting/' + generalBasePrefix + target + '?' + q);
  }
  if (id && !existing && !list)
    return <p role="alert">رکورد در دفتر انتخابی یافت نشد.</p>;
  const formTitle = generalBasePages.find((p) => p[0] === kind)?.[1];
  if (list)
    return (
      <section dir="rtl" className="space-y-3">
        <h2>
          فهرست {generalBasePages.find((p) => p[0] === 'lists/' + kind)?.[1]}
        </h2>
        <div className="flex gap-2">
          <Input
            aria-label="جستجو"
            placeholder="جستجوی کد یا عنوان"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button disabled={!canSave} onClick={() => go(kind)}>
            {formTitle}
          </Button>
        </div>
        <table className="w-full text-start text-sm">
          <thead>
            <tr>
              {[
                'کد',
                'عنوان',
                'وضعیت',
                ...(kind === 'groupings' ? ['گروه بالادست'] : []),
                ...fields.filter((f) => !f.when).map((f) => f.label),
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => (r.code + ' ' + r.title).includes(search.trim()))
              .map((r) => (
                <tr key={r.id} onDoubleClick={() => go(kind, r.id)}>
                  <td>{r.code}</td>
                  <td>
                    <button
                      className="text-primary underline"
                      onClick={() => go(kind, r.id)}
                    >
                      {r.title}
                    </button>
                  </td>
                  <td>{r.active ? 'فعال' : 'غیرفعال'}</td>
                  {kind === 'groupings' && (
                    <td>
                      {rows.find((p) => p.id === r.attributes.parentId)
                        ?.title ?? 'ریشه'}
                    </td>
                  )}
                  {fields
                    .filter((f) => !f.when)
                    .map((f) => (
                      <td key={f.key}>
                        {f.key === 'fundTypeId'
                          ? book.configurations.find(
                              (t) => t.id === r.attributes[f.key],
                            )?.title
                          : String(r.attributes[f.key] ?? '')}
                      </td>
                    ))}
                </tr>
              ))}
          </tbody>
        </table>
      </section>
    );
  return (
    <form
      dir="rtl"
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!canSave || pending.current) return;
        pending.current = true;
        setBusy(true);
        try {
          const result = await run<AccountingConfigurationV1>(
            'save-configuration',
            {
              kind,
              ...(existing ? { id: existing.id } : {}),
              code,
              title,
              titleEn: english,
              description: note,
              active,
              attributes: kind === 'groupings' ? { ...attrs, members } : attrs,
            },
            existing?.version,
          );
          if (result) go('lists/' + kind);
        } finally {
          setBusy(false);
          pending.current = false;
        }
      }}
    >
      <h2>{formTitle}</h2>
      <div className="flex gap-2">
        {['اطلاعات اصلی', 'یادداشت'].map((t, i) => (
          <Button
            type="button"
            key={t}
            variant="outline"
            aria-pressed={notes === !!i}
            onClick={() => setNotes(!!i)}
          >
            {t}
          </Button>
        ))}
      </div>
      <fieldset
        disabled={!canSave || busy}
        className="grid gap-3 border p-3 sm:grid-cols-2"
      >
        {notes ? (
          <label>
            یادداشت
            <textarea
              maxLength={2000}
              className="w-full border"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        ) : (
          <>
            {hasCode && (
              <label>
                کد *
                <Input
                  required
                  maxLength={40}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
            )}
            <label>
              {kind === 'features' ? 'نام ویژگی' : 'عنوان'} *
              <Input
                required
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            {['funds', 'cost-centers'].includes(kind) && (
              <label>
                عنوان به زبان دوم
                <Input
                  maxLength={160}
                  value={english}
                  onChange={(e) => setEnglish(e.target.value)}
                />
              </label>
            )}
            {fields
              .filter((f) => !f.when || attrs.featureType === f.when)
              .map((f) => (
                <label key={f.key} className="grid gap-1">
                  {f.label}
                  {f.choices || f.key === 'fundTypeId' ? (
                    <select
                      required
                      className="border p-2"
                      value={attrs[f.key] ?? ''}
                      onChange={(e) => edit(f.key, e.target.value)}
                    >
                      <option value="">انتخاب…</option>
                      {f.choices
                        ? f.choices.map((ch) => <option key={ch}>{ch}</option>)
                        : book.configurations
                            .filter((c) => c.kind === 'fund-types' && c.active)
                            .map((c) => (
                              <option value={c.id} key={c.id}>
                                {c.title}
                              </option>
                            ))}
                    </select>
                  ) : (
                    <Input
                      value={attrs[f.key] ?? ''}
                      onChange={(e) => edit(f.key, e.target.value)}
                    />
                  )}
                </label>
              ))}
            {kind === 'groupings' && attrs.entity && (
              <label>
                گروه بالادست
                <select
                  className="w-full border"
                  value={attrs.parentId ?? ''}
                  onChange={(e) => edit('parentId', e.target.value)}
                >
                  <option value="">ریشه</option>
                  {rows
                    .filter(
                      (r) =>
                        r.id !== id &&
                        r.active &&
                        r.attributes.entity === attrs.entity,
                    )
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {kind === 'groupings' && attrs.entity && (
              <label>
                اعضای گروه
                <select
                  multiple
                  className="w-full border"
                  value={members}
                  onChange={(e) =>
                    setMembers(
                      Array.from(e.target.selectedOptions, (o) => o.value),
                    )
                  }
                >
                  {available.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />{' '}
              فعال
            </label>
          </>
        )}
      </fieldset>
      <Button type="submit" disabled={!canSave || busy || !title.trim()}>
        ذخیره
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => go('lists/' + kind)}
      >
        فهرست
      </Button>
    </form>
  );
}
