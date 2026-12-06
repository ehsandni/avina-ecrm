import { ACCOUNTING_PERMISSIONS } from '../accounting';
export * from './user-access';
export * from './user-access-controls';
export * from './manual-access';
export * from './integrations-access';
import { HR_PERMISSION_CODES } from '../hr';
import { PROCUREMENT_PERMISSION_CODES } from '../procurement';
import { CUSTOMER_AFFAIRS_PERMISSIONS } from '../customer-affairs';
import { PACKAGE_PRICING_PERMISSION_CODES } from '../package-pricing';
import { MARKETING_PERMISSION_CODES } from '../marketing';
import { SYSTEM_PERMISSION_CODES } from '../system-management';
import {
  MANUAL_NEW_PERMISSIONS,
  PORTAL_SECTION_PERMISSIONS,
} from './manual-access';

export const HR_ADMIN_USERNAMES: readonly string[] = [
  'demo',
  'nirvana',
  'nima',
  'danial',
];

export const IAM_PERMISSION_CONTRACT_VERSION = 15 as const;
export const IAM_STEP_UP_CONTRACT_VERSION = 1 as const;

export const IAM_CORE_PERMISSION_CODES = [
  'iam.users.read',
  'iam.users.manage',
  'iam.roles.read',
  'iam.roles.manage',
  'iam.sessions.manage',
  'iam.audit.read',
] as const;

export const MASTER_DATA_PERMISSION_CODES = [
  'master_data.read',
  'master_data.create',
  'master_data.update',
  'master_data.status.manage',
  'master_data.export',
  'master_data.import',
  'master_data.audit.read',
  'master_data.currency_rate.create',
  'master_data.currency_rate.approve',
  'master_data.sensitive_contact.read',
  'master_data.sensitive_contact.unmask',
  'master_data.delete',
] as const;

export const CUSTOMER_PERMISSION_CODES = [
  'customers.read',
  'customers.create',
  'customers.update',
  'customers.delete',
  'customers.merge',
  'customers.consent.manage',
  'customers.sensitive.read',
] as const;

export const B2B_PERMISSION_CODES = [
  'b2b.agency.read',
  'b2b.agency.manage',
  'b2b.agreement.read',
  'b2b.agreement.manage',
  'b2b.agreement.approve',
  'b2b.credit.read',
  'b2b.credit.manage',
  'b2b.credit.approve',
  'b2b.rate.read',
  'b2b.rate.manage',
] as const;

export const LEGAL_ENTITY_AUTHENTICATED_BASELINE_PERMISSION_CODES = [
  'legal-entity.read',
  'legal-entity.switch',
] as const;

export const LEGAL_ENTITY_PERMISSION_CODES = [
  ...LEGAL_ENTITY_AUTHENTICATED_BASELINE_PERMISSION_CODES,
  'legal-entity.aggregate.read',
  'legal-entity.manage',
  'legal-entity.branding.manage',
  'legal-entity.audit.read',
  'legal-entity.document.issue',
  'legal-entity.document.reissue',
] as const;

export const DOCUMENT_PERMISSION_CODES = [
  'documents.list',
  'documents.metadata.read',
  'documents.file.read',
  'documents.download',
  'documents.upload',
  'documents.metadata.update',
  'documents.version.create',
  'documents.share.create',
  'documents.share.revoke',
  'documents.owner.change',
  'documents.category.manage',
  'documents.policy.manage',
  'documents.audit.read',
  'documents.quarantine.manage',
  'documents.delete',
  'documents.restore',
  'documents.export',
  'documents.sensitive.read',
  'documents.sensitive.download',
  'documents.customer_identity.read',
  'documents.sales.read',
  'documents.travel.read',
  'documents.procurement.read',
  'documents.finance.read',
  'documents.hr.read',
  'documents.organization.read',
  'documents.reporting.read',
  'documents.brand.read',
] as const;

export const IAM_SALES_PERMISSION_CODES = [
  'sales.contracts.read.own',
  'sales.contracts.read.branch',
  'sales.contracts.read.all',
  'sales.contracts.create',
  'sales.contracts.update.own',
  'sales.contracts.update.branch',
  'sales.contracts.confirm',
  'sales.contracts.cancel',
  'sales.payments.create',
  'sales.payments.read',
  'sales.reservation_request.create',
  'sales.audit.read',
  'sales.export',
] as const;

export const IAM_PERMISSION_CODES = [
  'seo.read',
  'seo.draft',
  'seo.publish',
  'seo.rollback',
  'seo.manage',
  ...MANUAL_NEW_PERMISSIONS.map(([code]) => code),
  ...PORTAL_SECTION_PERMISSIONS,
  ...PROCUREMENT_PERMISSION_CODES,
  ...IAM_CORE_PERMISSION_CODES,
  ...MASTER_DATA_PERMISSION_CODES,
  ...CUSTOMER_PERMISSION_CODES,
  ...B2B_PERMISSION_CODES,
  ...LEGAL_ENTITY_PERMISSION_CODES,
  ...DOCUMENT_PERMISSION_CODES,
  ...HR_PERMISSION_CODES,
  ...IAM_SALES_PERMISSION_CODES,
  ...PACKAGE_PRICING_PERMISSION_CODES,
  ...MARKETING_PERMISSION_CODES,
  ...SYSTEM_PERMISSION_CODES,
  ...Object.values(CUSTOMER_AFFAIRS_PERMISSIONS),
  'ticket_catalog.read',
  'ticket_catalog.manage',
  'ticket_catalog.tours.manage',
  'reservations.read',
  'reservations.insurance.manage',
  'reservations.documents.manage',
  ...ACCOUNTING_PERMISSIONS,
  'finance.read',
  'finance.export',
  'finance.request.manage',
  'finance.sale.approve',
  'finance.sale.reject',
  'finance.review.return',
  'finance.purchase.approve',
  'finance.purchase.reject',
  'finance.receipt.approve',
  'finance.payment.create',
  'finance.account.manage',
  'finance.financial_release.read',
  'finance.financial_release.approve',
  'reservations.hotel_purchase.write',

  'reservations.arrangements.update',
] as const;

export type IamPermissionCode =
  | (typeof IAM_PERMISSION_CODES)[number]
  | (typeof MANUAL_NEW_PERMISSIONS)[number][0]
  | (typeof PORTAL_SECTION_PERMISSIONS)[number]
  | 'ui.profile'
  | 'ui.administrator'
  | 'ui.manual.v3'
  | `ui.allow.${string}`
  | `ui.screen.${string}`
  | `ui.deny.${string}`;

export interface AuthenticatedActor {
  assignedRoleIds?: string[];
  userId: string;
  sessionId: string;
  permissions: IamPermissionCode[];
  branchIds: string[];
}

export interface BranchReference {
  id: string;
  code: string;
  name: string;
}

export type { LoginResponse } from './session';

export interface IamMfaStatusV1 {
  enabled: boolean;
  setupPending: boolean;
  lockedUntil: string | null;
}

export interface IamMfaStatusResponseV1 {
  data: IamMfaStatusV1;
}

export interface IamMfaSetupBeginInputV1 {
  currentPassword: string;
}

export interface IamMfaSetupBeginResponseV1 {
  data: {
    manualKey: string;
    otpAuthUri: string;
    expiresAt: string;
  };
}

export interface IamMfaSetupConfirmInputV1 {
  code: string;
}

export interface IamMfaSetupConfirmResponseV1 {
  data: IamMfaStatusV1;
}

export interface IamPersonalProfileV1 {
  displayName: string;
  email: string | null;
  phone: string | null;
  photoDocumentId: string | null;
  updatedAt: string | null;
}

export interface IamPersonalProfileResponseV1 {
  data: IamPersonalProfileV1;
}

export interface IamPersonalProfileUpdateInputV1 {
  displayName: string;
  email?: string | null;
  phone?: string | null;
  photoDocumentId?: string | null;
  photoBranchId?: string | null;
}
