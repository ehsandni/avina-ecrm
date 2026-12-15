import { describe, expect, it } from 'vitest';
import {
  USER_ACCESS_ADMIN_PERMISSION,
  canViewRoute,
  canViewScreen,
  PACKAGE_PRICING_PERMISSION_CODES,
  MANUAL_ACCESS_VERSION,
  MANUAL_ACCESS_ROLE_PREFIX,
} from '@nora/contracts';

import { authenticatedPermissionCodes } from './authenticated-permissions';

const role = (isActive: boolean, ...codes: string[]) => ({
  role: {
    isActive,
    permissions: codes.map((code) => ({ permission: { code } })),
  },
});

describe('administrator screen authority', () => {
  it('derives the screen marker only from active canonical administrator membership', () => {
    const admin = { role: { ...role(true).role, code: 'administrator' } };
    const permissions = authenticatedPermissionCodes([admin]);
    expect(permissions).toContain(USER_ACCESS_ADMIN_PERMISSION);
    expect(permissions).toContain('sales.contracts.create');
    expect(
      authenticatedPermissionCodes([
        { role: { ...admin.role, isActive: false } },
      ]),
    ).not.toContain(USER_ACCESS_ADMIN_PERMISSION);
  });
  it('ignores a stored marker or administrator title on a different role', () => {
    const namedRole = {
      role: {
        ...role(true, USER_ACCESS_ADMIN_PERMISSION).role,
        code: 'custom',
        name: 'مدیر',
      },
    };
    expect(authenticatedPermissionCodes([namedRole])).not.toContain(
      USER_ACCESS_ADMIN_PERMISSION,
      canViewRoute,
      canViewScreen,
    );
  });
});

describe('authenticated legal-entity baseline permissions', () => {
  it.each([
    ['staff role', [role(true, 'legal-entity.read', 'legal-entity.switch')]],
    ['no role', []],
    ['custom role', [role(true, 'customers.read')]],
    [
      'multiple roles',
      [role(true, 'customers.read'), role(true, 'master_data.read')],
    ],
    ['inactive role', [role(false, 'legal-entity.aggregate.read')]],
  ])(
    'grants read/switch to every active authenticated user with %s',
    (_, roles) => {
      const permissions = authenticatedPermissionCodes(roles);
      expect(permissions).toEqual(
        expect.arrayContaining(['legal-entity.read', 'legal-entity.switch']),
      );
    },
  );

  it('does not grant aggregate, admin, branding, audit or document permissions by baseline', () => {
    const permissions = authenticatedPermissionCodes([]);
    expect(permissions).toEqual(['legal-entity.read', 'legal-entity.switch']);
  });

  it('preserves explicitly assigned permissions without broadening branch scope', () => {
    expect(
      authenticatedPermissionCodes([
        role(true, 'legal-entity.aggregate.read', 'legal-entity.manage'),
      ]),
    ).toEqual([
      'legal-entity.read',
      'legal-entity.switch',
      'legal-entity.aggregate.read',
      'legal-entity.manage',
    ]);
  });
});

describe('sales role scope', () => {
  it.each(['مدیر', 'مدیر فروش'])(
    'gives active %s read-all and creation while retaining unrelated restrictions',
    (name) => {
      const manager = {
        role: { ...role(true).role, code: 'personal-access-manager', name },
      };
      const expert = {
        role: {
          ...role(true, 'sales.contracts.read.branch').role,
          code: 'sales_staff',
          name: 'کارشناس فروش',
        },
      };
      const codes = authenticatedPermissionCodes([manager, expert]);
      expect(codes).toContain('sales.contracts.read.all');
      expect(codes).toContain('sales.contracts.create');
      expect(codes).not.toContain('finance.payment.create');
      expect(
        authenticatedPermissionCodes([
          { role: { ...manager.role, isActive: false } },
        ]),
      ).not.toContain('sales.contracts.read.all');
    },
  );
  it('narrows inherited broad grants for an active sales expert', () => {
    const expert = {
      role: {
        ...role(
          true,
          'sales.contracts.read.all',
          'sales.contracts.update.branch',
        ).role,
        code: 'personal-access-123',
        name: 'کارشناس فروش',
      },
    };
    const permissions = authenticatedPermissionCodes([
      expert,
      role(true, 'sales.contracts.read.branch'),
    ]);
    expect(permissions).toContain('sales.contracts.read.own');
    expect(permissions).toContain('sales.contracts.update.own');
    expect(permissions).not.toContain('sales.contracts.read.all');
    expect(permissions).not.toContain('sales.contracts.read.branch');
    expect(permissions).not.toContain('sales.contracts.update.branch');
  });
  it('gives the sales manager system-wide read and contract creation', () => {
    const manager = {
      role: {
        ...role(true, 'sales.contracts.read.branch').role,
        code: 'personal-access-456',
        name: 'مدیر فروش',
      },
    };
    expect(authenticatedPermissionCodes([manager])).toContain(
      'sales.contracts.read.branch',
    );
    expect(authenticatedPermissionCodes([manager])).toContain(
      'sales.contracts.read.all',
    );
    expect(authenticatedPermissionCodes([manager])).toContain(
      'sales.contracts.create',
    );
  });
});

it('ignores an inactive expert role when resolving active manager permissions', () => {
  const expert = {
    role: {
      ...role(false, 'sales.contracts.read.all').role,
      code: 'sales_staff',
      name: 'کارشناس فروش',
    },
  };
  expect(
    authenticatedPermissionCodes([
      expert,
      role(true, 'sales.contracts.read.branch'),
    ]),
  ).toContain('sales.contracts.read.branch');
});

describe('manual snapshot company baseline', () => {
  it('retains read and switch for a valid restricted snapshot without administrative grants', () => {
    const snapshot = {
      role: {
        ...role(true, MANUAL_ACCESS_VERSION, 'customers.read').role,
        code: MANUAL_ACCESS_ROLE_PREFIX + 'test',
      },
    };
    const codes = authenticatedPermissionCodes([snapshot]);
    expect(codes).toContain('legal-entity.read');
    expect(codes).toContain('legal-entity.switch');
    expect(codes).not.toContain('legal-entity.aggregate.read');
    expect(codes).not.toContain('legal-entity.manage');
  });
});

it.each(['disabled', 'malformed', 'multiple'])(
  'keeps %s manual snapshots fail-closed',
  (kind) => {
    const snapshot = {
      role: {
        ...role(
          kind !== 'disabled',
          ...(kind === 'malformed' ? [] : [MANUAL_ACCESS_VERSION]),
        ).role,
        code: MANUAL_ACCESS_ROLE_PREFIX + 'test',
      },
    };
    expect(
      authenticatedPermissionCodes(
        kind === 'multiple' ? [snapshot, snapshot] : [snapshot],
      ),
    ).toEqual([]);
  },
);

it('grants package workspace operations to a package viewer without granting ticket catalog management', () => {
  const permissions = authenticatedPermissionCodes([
    role(true, 'package_pricing.read'),
  ]);
  expect(permissions).toEqual(
    expect.arrayContaining([...PACKAGE_PRICING_PERMISSION_CODES]),
  );
  expect(permissions).not.toContain('ticket_catalog.manage');
  expect(
    authenticatedPermissionCodes([role(false, 'package_pricing.read')]),
  ).not.toContain('package_pricing.period.manage');
});

it('makes a package workspace grant usable with no ticket or agency administration', () => {
  const snapshot = {
    role: {
      ...role(true, MANUAL_ACCESS_VERSION, 'ui.screen.sales.pricing').role,
      code: MANUAL_ACCESS_ROLE_PREFIX + 'workspace',
    },
  };
  const permissions = authenticatedPermissionCodes([snapshot]);
  expect(permissions).toEqual(
    expect.arrayContaining([...PACKAGE_PRICING_PERMISSION_CODES]),
  );
  for (const route of ['management', 'floating', 'generator'])
    expect(canViewRoute(permissions, '/sales/pricing/' + route)).toBe(true);
  for (const route of ['/sales/tours', '/ticket-management', '/organizations'])
    expect(canViewRoute(permissions, route)).toBe(false);
  expect(permissions).not.toContain('ticket_catalog.manage');
  expect(permissions).not.toContain('b2b.agency.read');
  expect(
    canViewRoute(
      [...permissions, 'ui.deny.sales.pricing.floating'],
      '/sales/pricing/floating',
    ),
  ).toBe(false);
});

it('inherits internal tabs within their own workspace and keeps explicit denies', () => {
  const permissions = [
    MANUAL_ACCESS_VERSION,
    'ui.screen.customers.home',
    'ui.screen.marketing.campaigns',
    'ui.deny.customers.tab.audit',
  ];
  expect(canViewScreen(permissions, 'customers.tab.contacts')).toBe(true);
  expect(canViewScreen(permissions, 'customers.tab.audit')).toBe(false);
  expect(canViewScreen(permissions, 'marketing.campaigns.tab.list')).toBe(true);
  expect(canViewScreen(permissions, 'marketing.settings.tab.roles')).toBe(
    false,
  );
});
