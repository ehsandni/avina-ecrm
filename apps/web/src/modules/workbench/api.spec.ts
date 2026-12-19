import type { LoginResponse } from '@nora/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  notificationsApi,
  notifyNotificationFeedChanged,
} from '@/modules/notifications/api/client';
import { ProfileUnauthorizedError } from '@/modules/profile/api/client';
import { loadWorkbenchHome, markWorkbenchNotificationRead } from './api';

vi.mock('@/modules/notifications/api/client', () => ({
  notificationsApi: { list: vi.fn(), markRead: vi.fn() },
  notifyNotificationFeedChanged: vi.fn(),
}));
const identity: LoginResponse = {
  user: {
    id: 'user-1',
    username: 'test-user',
    displayName: 'کاربر آزمون',
    email: null,
    branches: [],
    permissions: ['documents.metadata.read'],
  },
};
function dependencies() {
  return {
    identity: vi.fn().mockResolvedValue(identity),
    notifications: vi
      .fn()
      .mockResolvedValue({ data: [], meta: { unreadCount: 7, limit: 50 } }),
    documents: vi.fn().mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 10, total: 12, totalPages: 2 },
    }),
    activity: vi.fn().mockResolvedValue({ data: [] }),
    notes: vi.fn().mockResolvedValue({ data: [], folders: [] }),
    calendar: vi.fn().mockResolvedValue({ data: [] }),
    conversations: vi.fn().mockResolvedValue({ data: [] }),
  };
}
describe('native workbench owner services', () => {
  beforeEach(() => vi.clearAllMocks());
  it('does not request personal data without an authenticated identity', async () => {
    const deps = dependencies();
    deps.identity.mockResolvedValue(null);
    await expect(loadWorkbenchHome(deps)).rejects.toBeInstanceOf(
      ProfileUnauthorizedError,
    );
    expect(deps.notifications).not.toHaveBeenCalled();
    expect(deps.documents).not.toHaveBeenCalled();
    expect(deps.activity).not.toHaveBeenCalled();
  });
  it('does not fetch removed personal files and preserves actual notification counts', async () => {
    const deps = dependencies();
    const result = await loadWorkbenchHome(deps);
    expect(deps.activity).not.toHaveBeenCalled();
    expect(deps.notes).not.toHaveBeenCalled();
    expect(deps.notifications).toHaveBeenCalledWith(50);
    expect(deps.documents).not.toHaveBeenCalled();
    expect(result.notifications).toMatchObject({
      status: 'ready',
      data: { meta: { unreadCount: 7 } },
    });
    expect(result.documents).toEqual({ status: 'forbidden' });
  });
  it('does not request files without document permission', async () => {
    const deps = dependencies();
    deps.identity.mockResolvedValue({
      user: { ...identity.user, permissions: [] },
    });
    expect((await loadWorkbenchHome(deps)).documents).toEqual({
      status: 'forbidden',
    });
    expect(deps.documents).not.toHaveBeenCalled();
  });
  it('preserves an owner failure instead of reporting an empty collection', async () => {
    const deps = dependencies();
    deps.notifications.mockRejectedValue(new Error('offline'));
    const result = await loadWorkbenchHome(deps);
    expect(result.notifications).toEqual({
      status: 'error',
      message: 'offline',
    });
    expect(result.documents.status).toBe('forbidden');
  });
  it('does not contact the removed file source even if it would fail', async () => {
    const deps = dependencies();
    deps.documents.mockRejectedValue({ status: 403 });
    expect((await loadWorkbenchHome(deps)).documents).toEqual({
      status: 'forbidden',
    });
  });
  it('loads HR notices only when the authenticated account has HR access', async () => {
    const deps = {
      ...dependencies(),
      hrNotifications: vi
        .fn()
        .mockResolvedValue([{ id: 'notice-1', readAt: null }]),
    };
    await loadWorkbenchHome(deps);
    expect(deps.hrNotifications).not.toHaveBeenCalled();
    deps.identity.mockResolvedValue({
      user: { ...identity.user, permissions: ['hr.self'] },
    });
    expect((await loadWorkbenchHome(deps)).hrNotifications).toMatchObject({
      status: 'ready',
      data: [{ id: 'notice-1' }],
    });
    expect(deps.hrNotifications).toHaveBeenCalledOnce();
    deps.hrNotifications.mockRejectedValue(new Error('HR unavailable'));
    const partial = await loadWorkbenchHome(deps);
    expect(partial.hrNotifications).toEqual({
      status: 'error',
      message: 'HR unavailable',
    });
    expect(partial.notifications.status).toBe('ready');
  });
  it('only announces read-state changes after a successful owner mutation', async () => {
    vi.mocked(notificationsApi.markRead).mockRejectedValueOnce(
      new Error('denied'),
    );
    await expect(
      markWorkbenchNotificationRead('notification-1'),
    ).rejects.toThrow('denied');
    expect(notifyNotificationFeedChanged).not.toHaveBeenCalled();
    vi.mocked(notificationsApi.markRead).mockResolvedValueOnce({
      data: { updatedCount: 1 },
    });
    await markWorkbenchNotificationRead('notification-1');
    expect(notificationsApi.markRead).toHaveBeenCalledWith('notification-1');
    expect(notifyNotificationFeedChanged).toHaveBeenCalledOnce();
  });
});
