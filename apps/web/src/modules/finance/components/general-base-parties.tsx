'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AccountingSnapshotV1 } from '@nora/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { customersApi } from '@/modules/customers/public/entry';
import { Input } from '@/components/ui/form-controls';
import { Button } from '@/components/ui/button';
import { LedgerPersonDialog } from './ledger-person-dialog';
import { LedgerCompanyDialog } from './ledger-company-dialog';
import { generalBasePrefix } from '../general-base-routes';
export function GeneralParties({
  book,
  mode,
}: {
  book: AccountingSnapshotV1;
  mode: string;
}) {
  const params = useSearchParams(),
    router = useRouter(),
    id = params.get('recordId');
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(1),
    [kind, setKind] = useState<'person' | 'organization'>('person');
  const branch = book.book.branchId,
    list = mode === 'lists/parties';
  const found = useQuery({
    queryKey: ['accounting', 'general-parties', branch, kind, search, page],
    queryFn: () =>
      customersApi.selections('accounting', {
        branchId: branch,
        kind,
        role: 'all',
        search,
        status: 'active',
        sortBy: 'displayName',
        sortDirection: 'asc',
        page,
        pageSize: 50,
      }),
    enabled: list,
  });
  const person = useQuery({
    queryKey: ['accounting', 'general-person', branch, id],
    queryFn: () => customersApi.ledgerPerson(id!, branch),
    enabled: !!id && mode === 'person',
  });
  const company = useQuery({
    queryKey: ['accounting', 'general-company', branch, id],
    queryFn: () => customersApi.ledgerCompany(id!, branch),
    enabled: !!id && mode === 'company',
  });
  function go(dest: string, record?: string) {
    const q = new URLSearchParams({ bookId: book.book.id });
    if (record) q.set('recordId', record);
    router.push('/finance/accounting/' + generalBasePrefix + dest + '?' + q);
  }
  const done = () => go('lists/parties');
  if (!list) {
    const query = mode === 'person' ? person : company;
    if (id && query.isPending) return <p role="status">در حال دریافت…</p>;
    if (id && query.error) return <p role="alert">{query.error.message}</p>;
    return mode === 'person' ? (
      <LedgerPersonDialog
        book={book}
        initial={person.data?.data}
        onClose={done}
        onSelected={done}
      />
    ) : (
      <LedgerCompanyDialog
        book={book}
        initial={company.data?.data}
        onClose={done}
        onSelected={done}
      />
    );
  }
  const dest = kind === 'person' ? 'person' : 'company';
  return (
    <section className="space-y-3">
      <h2>اشخاص و شرکت‌ها</h2>
      <div className="flex gap-2">
        <select
          aria-label="نوع طرف حساب"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as typeof kind);
            setPage(1);
          }}
        >
          <option value="person">اشخاص</option>
          <option value="organization">شرکت‌ها</option>
        </select>
        <Input
          placeholder="جستجو"
          aria-label="جستجوی طرف حساب"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Button onClick={() => go(dest)}>
          {kind === 'person' ? 'معرفی شخص' : 'معرفی شرکت'}
        </Button>
      </div>
      {found.error && <p role="alert">{found.error.message}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th>کد</th>
            <th>عنوان</th>
          </tr>
        </thead>
        <tbody>
          {found.data?.data.map((r) => (
            <tr key={r.id} onDoubleClick={() => go(dest, r.id)}>
              <td>{r.personCode ?? r.companyCode}</td>
              <td>
                <button className="underline" onClick={() => go(dest, r.id)}>
                  {r.displayName}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
        قبلی
      </Button>
      <Button
        disabled={found.data?.data.length !== 50}
        onClick={() => setPage(page + 1)}
      >
        بعدی
      </Button>
    </section>
  );
}
