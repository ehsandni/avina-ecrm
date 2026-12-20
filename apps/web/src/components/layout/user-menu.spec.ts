import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

describe('authenticated user menu integration', () => {
  const menuSource = fs.readFileSync(
    path.resolve(__dirname, 'user-menu.tsx'),
    'utf8',
  );
  const shellSource = fs.readFileSync(
    path.resolve(__dirname, 'app-shell.tsx'),
    'utf8',
  );
  const profileSource = fs.readFileSync(
    path.resolve(
      __dirname,
      '../../modules/profile/components/profile-workspace.tsx',
    ),
    'utf8',
  );

  const accountSource = fs.readFileSync(
    path.resolve(__dirname, '../../modules/workbench/workbench-account.tsx'),
    'utf8',
  );
  const workbenchSource = fs.readFileSync(
    path.resolve(__dirname, '../../modules/workbench/workbench-workspace.tsx'),
    'utf8',
  );

  it('shows full placeholder labels without rendering their initials', () => {
    expect(menuSource).toContain('در حال دریافت اطلاعات');
    expect(menuSource).toContain('PROFILE_USER_FALLBACK');
    expect(menuSource).not.toContain('profileInitials');
    expect(menuSource).not.toContain('initials');
    expect(menuSource).toContain('data-user-avatar-placeholder');
    expect(menuSource).toContain('refreshAuthenticatedSession(api)');
    expect(menuSource).toContain('rememberHeaderSession(');
    expect(menuSource).toContain('response.user');
    expect(menuSource).toContain('max-w-36');
    expect(menuSource).toContain('block truncate text-xs font-bold');
    expect(menuSource).toContain('lg:block');
    expect(menuSource).toContain('data-user-menu-trigger');
  });

  it('shows only Workbench and logout menu actions', () => {
    expect(menuSource).toContain('href="/workbench"');
    expect(menuSource).not.toContain('href="/profile"');
    expect(menuSource).not.toContain('href="/profile?tab=preferences"');
    expect(menuSource).not.toContain('href="/profile?tab=security"');
    expect(menuSource).toContain('DropdownMenuTrigger asChild');
    expect(menuSource).not.toContain('data-user-role-label');
  });

  it('uses the existing logout operation and keeps notifications in the shell', () => {
    expect(menuSource).toContain('logoutAuthenticatedSession()');
    expect(menuSource).toContain('clearHeaderSession()');
    expect(shellSource).toContain('<NotificationCenter />');
    expect(shellSource).toContain('<UserMenu />');
  });

  it('loads and refreshes the persisted profile photo in the shared header', () => {
    expect(menuSource).toContain('.profilePhoto()');
    expect(menuSource).toContain('PROFILE_PHOTO_CHANGED_EVENT');
    expect(menuSource).toContain('URL.createObjectURL(blob)');
    expect(menuSource).toContain('className="size-full object-cover"');
    expect(accountSource).toContain('uploadProfilePhoto({');
    expect(accountSource).toContain(
      'window.dispatchEvent(new Event(PROFILE_PHOTO_CHANGED_EVENT))',
    );
  });

  it('redirects profile links to the inline Workbench account and keeps administrative data hidden', () => {
    expect(profileSource).toContain("redirect('/workbench?tab=account')");
    expect(workbenchSource).toContain('<AccountPanel');
    expect(accountSource).toContain('<PersonalDetailsForm');
    expect(accountSource).toContain('accountMfaStatus()');
    expect(accountSource).toContain('تأیید دومرحله‌ای');
    expect(accountSource).not.toMatch(
      /شعب مجاز|خلاصه دسترسی‌ها|تاریخچه ورود|لاگ نشست‌ها/,
    );
    expect(accountSource).not.toMatch(
      /accessToken|refreshToken|document\.cookie|localStorage|type="password"/i,
    );
    expect(accountSource).not.toMatch(
      /role.*(update|edit)|permission.*(update|edit)/i,
    );
  });
});
