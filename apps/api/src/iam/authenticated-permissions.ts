import type { IamPermissionCode } from '@nora/contracts';
import {
  LEGAL_ENTITY_AUTHENTICATED_BASELINE_PERMISSION_CODES,
  USER_ACCESS_ADMIN_PERMISSION,
  PACKAGE_PRICING_PERMISSION_CODES,
  canViewRoute,
  MANUAL_ACCESS_ROLE_PREFIX,
  MANUAL_ACCESS_VERSION,
} from '@nora/contracts';

export interface PermissionBearingRole {
  role: {
    isActive: boolean;
    code?: string;
    name?: string;
    permissions: Array<{ permission: { code: string } }>;
  };
}

export function salesManagerRolePermissions(
  roles: readonly {
    role: Pick<PermissionBearingRole['role'], 'isActive' | 'code' | 'name'>;
  }[],
): IamPermissionCode[] {
  const manager = roles.some(
    ({ role }) =>
      role.isActive &&
      (role.code === 'administrator' ||
        role.code === 'sales_manager' ||
        role.code === 'sales-manager' ||
        role.name === 'مدیر فروش' ||
        role.name === 'مدیر'),
  );
  return manager ? ['sales.contracts.read.all', 'sales.contracts.create'] : [];
}

function authenticatedRolePolicy(
  codes: IamPermissionCode[],
  roles: readonly PermissionBearingRole[],
) {
  if (
    codes.includes('package_pricing.read') &&
    canViewRoute(codes, '/sales/pricing/management')
  )
    codes = [...new Set([...codes, ...PACKAGE_PRICING_PERMISSION_CODES])];
  const managerCodes = salesManagerRolePermissions(roles);
  if (managerCodes.length) return [...new Set([...codes, ...managerCodes])];
  const expert = roles.some(
    ({ role }) =>
      role.isActive &&
      (role.code === 'sales_staff' || role.name === 'کارشناس فروش'),
  );
  if (!expert) return codes;
  return [
    ...new Set(
      codes.map((code) =>
        code === 'sales.contracts.read.all' ||
        code === 'sales.contracts.read.branch'
          ? 'sales.contracts.read.own'
          : code === 'sales.contracts.update.branch'
            ? 'sales.contracts.update.own'
            : code,
      ),
    ),
  ];
}

export function authenticatedPermissionCodes(
  roles: readonly PermissionBearingRole[],
): IamPermissionCode[] {
  const snapshots = roles.filter(({ role }) =>
    role.code?.startsWith(MANUAL_ACCESS_ROLE_PREFIX),
  );
  // Do not resurrect shared grants when a snapshot is disabled or malformed.
  if (snapshots.length) {
    if (
      snapshots.length !== 1 ||
      !snapshots[0]!.role.isActive ||
      !snapshots[0]!.role.permissions.some(
        ({ permission }) => permission.code === MANUAL_ACCESS_VERSION,
      )
    )
      return [];
    return authenticatedRolePolicy(
      [
        ...new Set<IamPermissionCode>([
          ...LEGAL_ENTITY_AUTHENTICATED_BASELINE_PERMISSION_CODES,
          ...snapshots[0]!.role.permissions.map(
            ({ permission }) => permission.code as IamPermissionCode,
          ),
        ]),
      ].filter((code) => code !== USER_ACCESS_ADMIN_PERMISSION),
      snapshots,
    );
  }
  const administrator = roles.some(
    ({ role }) => role.isActive && role.code === 'administrator',
  );
  const codes = [
    ...new Set<IamPermissionCode>([
      ...LEGAL_ENTITY_AUTHENTICATED_BASELINE_PERMISSION_CODES,
      ...roles
        .filter(({ role }) => role.isActive)
        .flatMap(({ role }) =>
          role.permissions.map(
            ({ permission }) => permission.code as IamPermissionCode,
          ),
        )
        .filter(
          (code) =>
            code !== USER_ACCESS_ADMIN_PERMISSION &&
            code !== MANUAL_ACCESS_VERSION &&
            !code.startsWith('ui.allow.'),
        ),
      ...(administrator ? [USER_ACCESS_ADMIN_PERMISSION] : []),
    ]),
  ];
  return authenticatedRolePolicy(codes, roles);
}
