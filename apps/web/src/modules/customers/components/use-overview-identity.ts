'use client';

import { hasAccessControl, type CustomerDetail } from '@nora/contracts';
import { useEffect, useState } from 'react';
import { useAccessActor } from '@/modules/iam/access-context';
import { customersApi } from '../api/client';
import { customerSensitiveRevealFeedback } from './customer-workspace-state';

export function useOverviewIdentity(
  customer: CustomerDetail | undefined,
  open: boolean,
) {
  const actor = useAccessActor();
  const permissions = actor?.permissions ?? [];
  const national =
    !!customer?.maskedNationalId &&
    hasAccessControl(permissions, 'field.customers.nationalId');
  const passport =
    !!customer?.maskedPassportNumber &&
    hasAccessControl(permissions, 'field.customers.passportNumber');
  const id =
    open &&
    (national || passport) &&
    permissions.includes('customers.sensitive.read')
      ? customer?.id
      : undefined;
  const key = id
    ? JSON.stringify([
        actor?.sessionId,
        id,
        customer?.version,
        national,
        passport,
      ])
    : null;
  const [result, setResult] = useState<{
    key: string;
    nationalId?: string | null;
    passportNumber?: string | null;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (!id || !key) return;
    let request: AbortController | undefined;
    function clear() {
      request?.abort();
      request = undefined;
      setResult(null);
    }
    function show() {
      if (!id || !key || request || document.visibilityState === 'hidden')
        return;
      const controller = new AbortController();
      request = controller;
      void customersApi.identityNumbers(id, controller.signal).then(
        ({ data }) => {
          if (!controller.signal.aborted) setResult({ key, ...data });
        },
        (error: unknown) => {
          if (!controller.signal.aborted)
            setResult({
              key,
              error: customerSensitiveRevealFeedback(error).message,
            });
        },
      );
    }
    function visibility() {
      if (document.visibilityState === 'hidden') clear();
      else show();
    }
    show();
    window.addEventListener('blur', clear);
    window.addEventListener('focus', show);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      clear();
      window.removeEventListener('blur', clear);
      window.removeEventListener('focus', show);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [id, key]);
  return key && result?.key === key ? result : null;
}
