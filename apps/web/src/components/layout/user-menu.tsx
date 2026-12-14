'use client';

import { ChevronDown, House, LogOut, UserRound } from 'lucide-react';
import Link from '@/components/access-link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import {
  AUTH_SESSION_RECOVERED_EVENT,
  refreshAuthenticatedSession,
} from '@/lib/auth-session';
import type { LoginResponse } from '@nora/contracts';
import { getPublicApiBaseUrl } from '@/lib/environment';
import {
  clearHeaderSession,
  readHeaderSession,
  rememberHeaderSession,
} from '@/lib/header-session';
import { faMessages } from '@/messages/fa';
import { useAccessActor } from '@/modules/iam/access-context';
import { logoutAuthenticatedSession } from '@/modules/profile/api/client';
import {
  PROFILE_PHOTO_CHANGED_EVENT,
  workbenchPersonalApi,
} from '@/modules/workbench/workbench-personal-api';
import { PROFILE_USER_FALLBACK } from '@/modules/profile/model/profile';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/overlays';

type UserIdentityState =
  | { status: 'loading'; displayName: 'در حال دریافت اطلاعات' }
  | {
      status: 'ready';
      displayName: string;
      loggedInAt: string;
    }
  | { status: 'error'; displayName: typeof PROFILE_USER_FALLBACK };

export function UserMenu() {
  const userId = useAccessActor()?.userId;
  return <SessionUserMenu key={userId ?? ''} userId={userId} />;
}

function SessionUserMenu({ userId }: { userId: string | undefined }) {
  const router = useRouter();
  const [identity, setIdentity] = useState<UserIdentityState>({
    status: 'loading',
    displayName: 'در حال دریافت اطلاعات',
  });
  const [photoUrl, setPhotoUrl] = useState('');

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const applySession = (response: LoginResponse) => {
      if (!active || response.user.id !== userId) return;
      const cached = readHeaderSession(undefined, userId);
      const remembered = rememberHeaderSession(
        response.user,
        cached?.loggedInAt,
      );
      setIdentity({
        status: 'ready',
        displayName: remembered.displayName,
        loggedInAt: remembered.loggedInAt,
      });
    };
    const recovered = (event: Event) =>
      applySession((event as CustomEvent<LoginResponse>).detail);
    window.addEventListener(AUTH_SESSION_RECOVERED_EVENT, recovered);
    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        // Login and genuine session recovery persist the authenticated display
        // summary. Reopening an ERP page must not rotate a healthy session.
        const saved = readHeaderSession(undefined, userId);
        if (saved) {
          setIdentity({
            status: 'ready',
            displayName: saved.displayName,
            loggedInAt: saved.loggedInAt,
          });
          return;
        }
        const api = getPublicApiBaseUrl();
        const response = api ? await refreshAuthenticatedSession(api) : null;
        if (!active) return;
        if (!response || response.user.id !== userId) {
          setIdentity({ status: 'error', displayName: PROFILE_USER_FALLBACK });
          return;
        }
        applySession(response);
      })
      .catch(() => {
        if (!active) return;
        const cached = readHeaderSession(undefined, userId);
        setIdentity(
          cached
            ? {
                status: 'ready',
                displayName: cached.displayName,
                loggedInAt: cached.loggedInAt,
              }
            : { status: 'error', displayName: PROFILE_USER_FALLBACK },
        );
      });
    return () => {
      active = false;
      window.removeEventListener(AUTH_SESSION_RECOVERED_EVENT, recovered);
    };
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let objectUrl = '';
    let photoRequest = 0;
    const loadPhoto = () => {
      const request = ++photoRequest;
      void workbenchPersonalApi
        .profilePhoto()
        .then((blob) => {
          if (!active || request !== photoRequest) return;
          const nextUrl = URL.createObjectURL(blob);
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = nextUrl;
          setPhotoUrl(nextUrl);
        })
        .catch(() => {
          if (!active || request !== photoRequest) return;
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = '';
          setPhotoUrl('');
        });
    };
    loadPhoto();
    window.addEventListener(PROFILE_PHOTO_CHANGED_EVENT, loadPhoto);
    window.addEventListener(AUTH_SESSION_RECOVERED_EVENT, loadPhoto);
    return () => {
      active = false;
      window.removeEventListener(PROFILE_PHOTO_CHANGED_EVENT, loadPhoto);
      window.removeEventListener(AUTH_SESSION_RECOVERED_EVENT, loadPhoto);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [userId]);

  async function signOut() {
    await logoutAuthenticatedSession().catch(() => undefined);
    clearHeaderSession();
    router.replace('/login');
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`${faMessages.shell.userMenu}: ${identity.displayName}`}
          className="max-w-52 min-w-10 overflow-hidden rounded-xl border border-border/70 bg-surface/80 px-1.5 shadow-sm sm:px-2.5"
          data-header-session-summary
          data-user-menu-trigger
          variant="secondary"
        >
          <span
            aria-hidden="true"
            data-user-avatar-placeholder={!photoUrl || undefined}
            className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-primary text-xs font-black text-primary-foreground"
          >
            {!photoUrl && <UserRound className="size-5 lg:hidden" />}
            {photoUrl && (
              // Authenticated object URLs cannot be rendered through next/image.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt=""
                className="size-full object-cover"
                src={photoUrl}
                onError={() => setPhotoUrl('')}
              />
            )}
          </span>
          <span className="hidden min-w-0 max-w-36 text-start lg:block">
            <span className="block truncate text-xs font-bold">
              {identity.displayName}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className="hidden size-4 shrink-0 lg:block"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem asChild>
          <Link href="/workbench">
            <House aria-hidden="true" className="size-4" />
            میزکار من
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="text-destructive"
          onSelect={() => void signOut()}
        >
          <LogOut aria-hidden="true" className="size-4" />
          {faMessages.shell.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
