import { Building2, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { ErrorState, Skeleton } from '@/components/ui/surfaces';
import { PersonalDetailsForm } from '../profile/components/personal-details-form';
import { accountMfaStatus } from '../profile/api/client';
import {
  PROFILE_PHOTO_CHANGED_EVENT,
  workbenchPersonalApi,
} from './workbench-personal-api';
import { useLegalEntityContext } from '@/modules/legal-entities/components/legal-entity-context';
import { legalEntitySelectionLabel } from '@/modules/legal-entities/model/context';
import type { WorkbenchHome } from './model';
import ui from './account.module.css';
export function AccountPanel({
  user,
  photo,
  password,
  onSaved,
}: {
  user: WorkbenchHome['user'];
  photo: string;
  password: ReactNode;
  onSaved: (name: string) => void;
}) {
  const company = useLegalEntityContext();
  const [mfa, setMfa] = useState('…');
  useEffect(() => {
    let active = true;
    void accountMfaStatus()
      .then((data) => {
        if (active)
          setMfa(
            data.enabled
              ? 'فعال'
              : data.setupPending
                ? 'در انتظار تکمیل'
                : 'غیرفعال',
          );
      })
      .catch(() => {
        if (active) setMfa('در دسترس نیست');
      });
    return () => {
      active = false;
    };
  }, []);
  const [personal, setPersonal] = useState<{
    displayName: string;
    email: string | null;
    phone: string | null;
    photoDocumentId: string | null;
  } | null>(null);

  const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    void workbenchPersonalApi
      .profile()
      .then(({ data }) => {
        if (disposed) return;
        setPersonal(data);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : 'دریافت تنظیمات شخصی انجام نشد.',
        ),
      );
    return () => {
      disposed = true;
    };
  }, [user.id]);

  return (
    <div className={ui.layout}>
      <section className="min-w-0">
        {error ? (
          <ErrorState title="تنظیمات شخصی دریافت نشد" description={error} />
        ) : null}
        {!personal && !error ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : personal ? (
          <PersonalDetailsForm
            key={user.id}
            username={user.username}
            initialPhotoUrl={photo}
            initial={{
              displayName: personal.displayName,
              email: personal.email ?? '',
              phone: personal.phone ?? '',
            }}
            onSave={async (details, photo) => {
              const branchId = user.branches[0]?.id;
              if (photo) {
                if (!branchId)
                  throw new Error('شعبه مجاز برای ذخیره عکس پیدا نشد.');
                const uploaded = await workbenchPersonalApi.uploadProfilePhoto({
                  branchId,
                  title: `عکس پروفایل ${details.displayName}`,
                  file: photo,
                  ...details,
                });
                const savedProfile = uploaded.data.profile
                  ? { data: uploaded.data.profile }
                  : await workbenchPersonalApi.updateProfile({
                      ...details,
                      photoDocumentId: uploaded.data.id,
                      photoBranchId: branchId,
                    });
                setPersonal(savedProfile.data);
                onSaved(savedProfile.data.displayName);
                window.dispatchEvent(new Event(PROFILE_PHOTO_CHANGED_EVENT));
                return;
              }
              const photoDocumentId = personal.photoDocumentId;
              const photoBranchId = photoDocumentId ? (branchId ?? null) : null;
              const response = await workbenchPersonalApi.updateProfile({
                ...details,
                photoDocumentId,
                photoBranchId,
              });
              setPersonal(response.data);
              onSaved(response.data.displayName);
            }}
          />
        ) : null}
      </section>
      <aside className={ui.panel}>
        <h2 className={ui.heading}>تنظیمات حساب</h2>
        <dl>
          <div>
            <dt>
              <Building2 />
              شرکت فعال
            </dt>
            <dd>
              {company.context
                ? legalEntitySelectionLabel(
                    company.context.selection,
                    company.entities,
                  )
                : '—'}
            </dd>
          </div>
          <div>
            <dt>
              <ShieldCheck />
              تأیید دومرحله‌ای
            </dt>
            <dd>{mfa}</dd>
          </div>
        </dl>
        {password}
      </aside>
    </div>
  );
}
