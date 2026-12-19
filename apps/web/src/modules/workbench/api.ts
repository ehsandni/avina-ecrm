import type { LoginResponse } from '@nora/contracts';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { hrApi } from '@/modules/hr/hr-api';
import { canReadWorkbenchHr } from './connections';
import { documentsApi } from '@/modules/documents/api/client';
import {
  notificationsApi,
  notifyNotificationFeedChanged,
} from '@/modules/notifications/api/client';
import { ProfileUnauthorizedError } from '@/modules/profile/api/client';
import type { Resource, WorkbenchHome } from './model';
import { messagingApi } from './messaging-api';
import { workbenchPersonalApi } from './workbench-personal-api';

async function resource<T>(operation: () => Promise<T>): Promise<Resource<T>> {
  try {
    return { status: 'ready', data: await operation() };
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'status' in error &&
      error.status === 403
    )
      return { status: 'forbidden' };
    return {
      status: 'error',
      message:
        error instanceof Error ? error.message : 'دریافت اطلاعات انجام نشد.',
    };
  }
}
interface Dependencies {
  hrNotifications?: typeof hrApi.notifications;
  identity: () => Promise<LoginResponse | null>;
  notifications: typeof notificationsApi.list;
  documents: typeof documentsApi.list;
  calendar: typeof workbenchPersonalApi.calendar;
  conversations: typeof messagingApi.conversations;
}
export async function loadWorkbenchHome(
  dependencies?: Dependencies,
): Promise<WorkbenchHome> {
  const deps = dependencies ?? {
    identity: async () => {
      const base = getPublicApiBaseUrl();
      if (!base) throw new Error('ارتباط با سامانه برقرار نیست.');
      return refreshAuthenticatedSession(base);
    },
    hrNotifications: hrApi.notifications,
    notifications: notificationsApi.list,
    documents: documentsApi.list,
    calendar: workbenchPersonalApi.calendar,
    conversations: messagingApi.conversations,
  };
  const identity = await deps.identity();
  if (!identity) throw new ProfileUnauthorizedError();
  const [notifications, documents, calendar, conversations, hrNotifications] =
    await Promise.all([
      resource(() => deps.notifications(50)),
      Promise.resolve({ status: 'forbidden' } as const),
      resource(deps.calendar),
      resource(deps.conversations),
      canReadWorkbenchHr(identity.user.permissions) && deps.hrNotifications
        ? resource(deps.hrNotifications)
        : Promise.resolve({ status: 'forbidden' } as const),
    ]);
  return {
    user: identity.user,
    notifications,
    hrNotifications,
    documents,
    calendar,
    conversations,
  };
}
export async function markWorkbenchNotificationRead(id: string): Promise<void> {
  await notificationsApi.markRead(id);
  notifyNotificationFeedChanged();
}
