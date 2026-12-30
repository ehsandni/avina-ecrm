import { airlineEmblem } from './airline-emblem';
import { FinanceContractWorkflow } from '../finance/operations/contract-workflow.service';
import {
  attachmentMimeType,
  receiptFileSupported,
  documentMimeTypes,
  XLS_MIME,
} from '@nora/contracts';
import { spreadsheetFileType } from './spreadsheet-file-type';
import { spreadsheetZipTypeFromRanges } from './spreadsheet-zip-ranges';
import { canSelectForWorkflow } from '../common/workflow-selection.policy';
import { isOptionalOperationReason } from '@nora/contracts';
import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type { ActivityWindow } from '../common/organization-activity';
import type { Readable } from 'node:stream';
import { HrDirectoryService } from '../hr/hr-directory.service';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  DocumentAccessGrantResponseV1,
  DocumentAccessPurposeCode,
  DocumentCaseOptionsQueryV1,
  DocumentCaseOptionsResponseV1,
  DocumentAuditEventV1,
  DocumentBulkActionInputV1,
  DocumentBulkActionResponseV1,
  DocumentConfidentialityCode,
  DocumentDetailV1,
  DocumentDomainCode,
  DocumentListItemV1,
  DocumentListQueryV1,
  DocumentOptionsResponseV1,
  DocumentSortCode,
  DocumentVersionV1,
} from '@nora/contracts';

import type {
  DocumentAccessGrantDto,
  DocumentArchiveActionDto,
  DocumentDeleteDto,
  DocumentUpdateDto,
  DocumentUploadDto,
} from './documents.dto';
import { IAM_STEP_UP_PORT, type IamStepUpPort } from '../iam/iam-step-up.port';
import {
  allowedDocumentDomains,
  type DocumentDetailRow,
  type DocumentListRow,
  DocumentsRepository,
} from './documents.repository';
import { DocumentsScanProcessor } from './documents.scan-processor';
import { LocalDocumentStorage } from './documents.storage';
import type { StagedDocumentFile } from './document-multipart.interceptor';
import { SettingsRuntimeService } from '../settings/settings-runtime.service';
import {
  MAX_DOCUMENT_SIZE_BYTES,
  validateUploadFile,
} from './documents.validation';

export interface UploadedDocumentFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export interface DocumentRequestMetadata {
  ipAddress?: string;
  userAgent?: string;
  sensitiveReason?: string;
  accessGrantToken?: string;
  confidentialAccessGrantToken?: string;
}

export interface MasterDataLogoDocumentResult {
  id: string;
  reused: boolean;
  scanStatus: DocumentVersionV1['scanStatus'];
}

export interface ProfilePhotoDocumentResult {
  id: string;
  scanStatus: DocumentVersionV1['scanStatus'];
}

export interface WorkbenchFeedbackAttachmentDocumentResult {
  id: string;
  scanStatus: DocumentVersionV1['scanStatus'];
}

export interface MessagingAttachmentDocumentResult {
  id: string;
  scanStatus: DocumentVersionV1['scanStatus'];
}

export interface SystemContractTemplateDocumentResult {
  id: string;
  originalFileName: string;
  scanStatus: DocumentVersionV1['scanStatus'];
  sizeBytes: number;
}

const MASTER_DATA_LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const TOUR_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
// Server-only capability: never accepted from a DTO or HTTP query.
const masterDataLogoScanExemption = Symbol('master-data-logo-antivirus-exempt');
const sanitizedTourImage = Symbol('sanitized-tour-image');

function masterDataLogoMarker(file: UploadedDocumentFile): string {
  const bytes = createHash('sha256')
    .update(file.buffer)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const token = bytes.toString('hex');
  return `master-data-logo-v1:${token.slice(0, 8)}-${token.slice(8, 12)}-${token.slice(12, 16)}-${token.slice(16, 20)}-${token.slice(20)}`;
}

function brandDocumentActor(
  actor: AuthenticatedActor,
  ...permissions: AuthenticatedActor['permissions'][number][]
): AuthenticatedActor {
  const grants: AuthenticatedActor['permissions'] = [
    ...actor.permissions,
    'documents.brand.read',
    ...permissions,
  ];
  return {
    ...actor,
    permissions: [...new Set(grants)],
  };
}

function profilePhotoActor(
  actor: AuthenticatedActor,
  ...permissions: AuthenticatedActor['permissions'][number][]
): AuthenticatedActor {
  const grants: AuthenticatedActor['permissions'] = [
    ...actor.permissions,
    'documents.brand.read',
    ...permissions,
  ];
  return {
    ...actor,
    permissions: [...new Set(grants)],
  };
}

function systemContractTemplateActor(
  actor: AuthenticatedActor,
): AuthenticatedActor {
  const grants: AuthenticatedActor['permissions'] = [
    ...actor.permissions,
    'documents.brand.read',
  ];
  return {
    ...actor,
    permissions: [...new Set(grants)],
  };
}

const validSortFields = new Set<DocumentSortCode>([
  'createdAt',
  'updatedAt',
  'title',
  'archiveCode',
  'validUntil',
  'sizeBytes',
]);

function detectMimeType(
  bytes: Buffer,
  declaredMimeType: string,
  spreadsheet = spreadsheetFileType(bytes),
): string {
  if (spreadsheet) return spreadsheet;
  if (bytes.subarray(0, 4).equals(Buffer.from('%PDF')))
    return 'application/pdf';
  if (
    bytes.length >= 8 &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    declaredMimeType.includes('wordprocessingml')
  )
    return declaredMimeType;
  if (
    declaredMimeType.startsWith('text/') &&
    !bytes.subarray(0, Math.min(bytes.length, 1024)).includes(0)
  )
    return declaredMimeType;
  return 'application/octet-stream';
}

function maskReference(value: string | null): string | null {
  if (!value) return null;
  return value.length <= 4 ? '••••' : `••••${value.slice(-4)}`;
}

function maskHash(value: string): string {
  return `${value.slice(0, 8)}…${value.slice(-4)}`;
}

function summarizeIp(value?: string): string {
  if (!value) return 'unknown';
  const normalized = value.replace(/^::ffff:/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(normalized)) {
    const parts = normalized.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }
  return normalized.includes(':')
    ? `${normalized.split(':').slice(0, 3).join(':')}:…`
    : 'masked';
}

function summarizeUserAgent(value?: string): string {
  return (value?.replace(/[\r\n]/g, ' ').trim() || 'unknown').slice(0, 240);
}

function mapVersion(
  row: DocumentDetailRow['versions'][number],
  revealMetadata = true,
  revealIdentity = true,
): DocumentVersionV1 {
  return {
    id: row.id,
    versionNumber: row.versionNumber,
    originalFileName: revealMetadata ? row.originalFileName : 'سند محرمانه',
    safeDownloadName: revealMetadata ? row.safeDownloadName : 'سند محرمانه',
    detectedMimeType: revealMetadata
      ? row.detectedMimeType
      : 'application/octet-stream',
    extension: revealMetadata ? row.extension : 'bin',
    sizeBytes: revealMetadata ? Number(row.sizeBytes) : 0,
    sha256Masked: revealMetadata ? maskHash(row.sha256) : '••••••',
    scanStatus: row.scanStatus,
    versionNote: revealMetadata ? row.versionNote : 'محرمانه',
    createdBy: revealIdentity
      ? row.createdBy
      : { id: '00000000-0000-0000-0000-000000000000', displayName: 'محرمانه' },
    createdAt: row.createdAt.toISOString(),
  };
}

function canReadSensitive(
  confidentiality: DocumentConfidentialityCode,
  permissions: readonly string[],
): boolean {
  return (
    (confidentiality !== 'CONFIDENTIAL' && confidentiality !== 'RESTRICTED') ||
    permissions.includes('documents.sensitive.read')
  );
}

function canRevealDocumentMetadata(
  row: DocumentListRow,
  actor: AuthenticatedActor,
  confidentialAccessGranted = false,
): boolean {
  return (
    canReadSensitive(row.confidentiality, actor.permissions) &&
    (row.confidentiality !== 'CONFIDENTIAL' ||
      row.confidentialAccessCodeHash === null ||
      confidentialAccessGranted) &&
    !(isWorkbenchFeedbackAttachment(row) && row.ownerUserId !== actor.userId)
  );
}

function isWorkbenchFeedbackAttachment(row: DocumentListRow): boolean {
  return (
    row.sourceModule === 'WORKBENCH' &&
    row.sourceEntityType === 'WorkbenchFeedback'
  );
}

const previewableImageMimeTypes = new Set(['image/jpeg', 'image/png']);
function fileDeliveryScanAllowed(status: string): boolean {
  return [
    'CLEAN',
    'PENDING_SCAN',
    'AWAITING_ANTIVIRUS_ADAPTER',
    'SCAN_FAILED',
  ].includes(status);
}
const scrypt = promisify(scryptCallback);

const configuredMimeTypes: Readonly<Record<string, readonly string[]>> = {
  PDF: ['application/pdf'],
  JPG: ['image/jpeg'],
  PNG: ['image/png'],
  XLSX: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    XLS_MIME,
  ],
  XLS: [XLS_MIME],
  JFIF: ['image/jpeg'],
};

function confidentialityFromSetting(
  value: unknown,
): DocumentConfidentialityCode | undefined {
  if (value === 'INTERNAL' || value === 'داخلی') return 'INTERNAL';
  if (value === 'CONFIDENTIAL' || value === 'محرمانه') return 'CONFIDENTIAL';
  if (value === 'RESTRICTED' || value === 'محدود') return 'RESTRICTED';
  return undefined;
}

export interface DocumentFileDelivery {
  stream: Readable;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

function mapListItem(
  row: DocumentListRow,
  actor: AuthenticatedActor,
  confidentialAccessGranted = false,
): DocumentListItemV1 {
  if (!row.currentVersion) {
    throw new ConflictException('نسخه جاری سند نامعتبر است.');
  }
  const permissions = actor.permissions;
  const hasConfidentialAccessCode = Boolean(
    row.confidentialAccessCodeHash && row.confidentiality === 'CONFIDENTIAL',
  );
  const sensitiveAllowed =
    canReadSensitive(row.confidentiality, permissions) &&
    (!isWorkbenchFeedbackAttachment(row) ||
      row.ownerUserId === actor.userId ||
      permissions.includes('documents.sensitive.read'));
  const revealMetadata = canRevealDocumentMetadata(
    row,
    actor,
    confidentialAccessGranted,
  );
  return {
    id: row.id,
    archiveCode: hasConfidentialAccessCode ? 'DOC-••••••' : row.archiveCode,
    title: revealMetadata ? row.title : 'سند محرمانه ••••••',
    description: revealMetadata ? row.description : null,
    senderName: revealMetadata ? row.senderName : null,
    isIncomingLetter: row.isIncomingLetter,
    type: revealMetadata
      ? row.documentType
      : {
          id: row.documentType.id,
          code: 'PROTECTED',
          name: 'سند محرمانه',
          domain: 'GENERAL',
        },
    category: revealMetadata ? row.category : null,
    owner: revealMetadata
      ? row.owner
      : { id: '00000000-0000-0000-0000-000000000000', displayName: 'محرمانه' },
    branchId: row.branchId,
    confidentiality: row.confidentiality,
    archiveStatus: row.archiveStatus,
    isIncomplete: row.isIncomplete,
    requiresStepUpVerification: row.requiresStepUpVerification,
    requiresConfidentialAccessCode: hasConfidentialAccessCode,
    validUntil: revealMetadata ? (row.validUntil?.toISOString() ?? null) : null,
    version: row.version,
    currentVersion: mapVersion(
      row.currentVersion as DocumentDetailRow['versions'][number],
      revealMetadata,
      revealMetadata,
    ),
    capabilities: {
      viewFile:
        permissions.includes('documents.file.read') &&
        sensitiveAllowed &&
        (!hasConfidentialAccessCode || confidentialAccessGranted),
      download:
        permissions.includes('documents.file.read') &&
        permissions.includes('documents.download') &&
        sensitiveAllowed &&
        (!hasConfidentialAccessCode || confidentialAccessGranted),
      uploadVersion: permissions.includes('documents.version.create'),
      editMetadata:
        permissions.includes('documents.metadata.update') &&
        !(
          row.sourceModule === 'WORKBENCH' &&
          row.sourceEntityType === 'WorkbenchFeedback'
        ),
      viewAudit: permissions.includes('documents.audit.read'),
      archive:
        permissions.includes('documents.delete') &&
        row.archiveStatus === 'ACTIVE',
      restore:
        permissions.includes('documents.restore') &&
        row.archiveStatus === 'ARCHIVED' &&
        !row.legalHoldActive,
      markIncomplete: permissions.includes('documents.metadata.update'),
      permanentDelete:
        permissions.includes('documents.delete') && !row.legalHoldActive,
    },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function hashConfidentialCode(code: string) {
  const salt = randomBytes(24);
  const hash = (await scrypt(code, salt, 64)) as Buffer;
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

async function verifyConfidentialCode(
  code: string,
  saltHex: string,
  expectedHex: string,
) {
  const actual = (await scrypt(
    code,
    Buffer.from(saltHex, 'hex'),
    64,
  )) as Buffer;
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(DocumentsRepository)
    private readonly repository: DocumentsRepository,
    @Inject(LocalDocumentStorage)
    private readonly storage: LocalDocumentStorage,
    @Inject(DocumentsScanProcessor)
    private readonly scanProcessor: DocumentsScanProcessor,
    @Inject(IAM_STEP_UP_PORT)
    private readonly iamStepUp: IamStepUpPort,
    @Inject(HrDirectoryService)
    private readonly hrDirectory: HrDirectoryService,
    @Optional()
    @Inject(SettingsRuntimeService)
    private readonly settings?: SettingsRuntimeService,
    @Optional()
    @Inject(FinanceContractWorkflow)
    private readonly financialWorkflow?: FinanceContractWorkflow,
  ) {}

  /** Public storage-health port; consumers never access Documents storage directly. */
  async storageHealth(): Promise<void> {
    await this.storage.health();
  }

  private assertDomain(
    domain: DocumentDomainCode,
    permissions: readonly string[],
  ): void {
    if (!allowedDocumentDomains(permissions).includes(domain)) {
      throw new ForbiddenException('دسترسی به دامنه این سند مجاز نیست.');
    }
  }

  /** Public ownership/reference check; Workbench never reads Documents tables. */
  async assertWorkbenchFeedbackAttachments(
    documentIds: readonly string[],
    feedbackId: string,
    branchId: string,
    anonymous: boolean,
    actor: AuthenticatedActor,
  ): Promise<void> {
    await this.assertWorkbenchOwnedAttachments(
      documentIds,
      'WorkbenchFeedback',
      feedbackId,
      branchId,
      actor,
      anonymous ? 'RESTRICTED' : 'INTERNAL',
    );
  }

  async assertWorkbenchOwnedAttachments(
    documentIds: readonly string[],
    sourceEntityType: string,
    sourceEntityId: string,
    branchId: string,
    actor: AuthenticatedActor,
    confidentiality?: DocumentConfidentialityCode,
  ): Promise<Array<{ id: string; title: string }>> {
    if (!documentIds.length) return [];
    if (!actor.branchIds.includes(branchId))
      throw new ForbiddenException('شعبه فایل در دامنه دسترسی نیست.');
    const uniqueIds = [...new Set(documentIds)];
    const matches = await this.repository.workbenchOwnedAttachmentIds({
      documentIds: uniqueIds,
      sourceModule:
        sourceEntityType === 'MessagingMessage' ? 'MESSAGING' : 'WORKBENCH',
      sourceEntityType,
      sourceEntityId,
      branchId,
      ownerUserId: actor.userId,
      ...(confidentiality ? { confidentiality } : {}),
    });
    if (matches.length !== uniqueIds.length) {
      throw new BadRequestException(
        'یک یا چند فایل پیوست متعلق به این رکورد میزکار نیست.',
      );
    }
    return matches.map(({ id, title, currentVersion }) => ({
      id,
      title: currentVersion?.originalFileName || title,
    }));
  }

  /**
   * Narrow owner-only boundary for an account avatar. The caller cannot choose
   * a Documents domain, owner or source reference and gains no catalogue access.
   */
  async uploadOwnProfilePhoto(
    input: { branchId: string; title: string },
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<ProfilePhotoDocumentResult> {
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException('شعبه عکس پروفایل خارج از دسترسی شما است.');
    if (!file) throw new BadRequestException('انتخاب عکس پروفایل الزامی است.');
    if (!['image/png', 'image/jpeg'].includes(file.mimetype))
      throw new UnsupportedMediaTypeException(
        'عکس پروفایل باید PNG یا JPEG باشد.',
      );
    if (file.size < 1 || file.size > 5 * 1024 * 1024)
      throw new BadRequestException('حجم عکس باید حداکثر ۵ مگابایت باشد.');

    const values = await this.repository.options(actor.branchIds, ['BRAND']);
    const branch = values.branches.find(({ id }) => id === input.branchId);
    const owner = values.owners.find(({ id }) => id === actor.userId);
    const documentType = values.documentTypes.find(
      ({ code }) => code === 'BRAND_ASSET_TEMPLATE',
    );
    const category = values.categories.find(
      ({ code }) => code === 'BRAND_ASSETS',
    );
    if (!branch)
      throw new ForbiddenException('شعبه مجاز عکس پروفایل پیدا نشد.');
    if (!owner || !documentType || !category)
      throw new ConflictException(
        'پیش‌نیاز ذخیره عکس پروفایل در آرشیو اسناد کامل نیست.',
      );

    const title = input.title.trim().slice(0, 240) || 'عکس پروفایل';
    const uploaded = await this.upload(
      {
        title,
        description: 'عکس پروفایل ثبت‌شده در تنظیمات شخصی',
        documentTypeId: documentType.id,
        categoryId: category.id,
        branchId: branch.id,
        ownerUserId: owner.id,
        confidentiality: 'INTERNAL',
        sourceModule: 'WORKBENCH',
        sourceEntityType: 'IamProfile',
        sourceEntityId: actor.userId,
        sourceDisplayLabel: title,
        versionNote: 'عکس پروفایل',
      },
      file,
      profilePhotoActor(actor),
      metadata,
    );
    return {
      id: uploaded.data.id,
      scanStatus: uploaded.data.currentVersion.scanStatus,
    };
  }

  /**
   * Narrow owner-only boundary for a Workbench feedback attachment. The caller
   * cannot choose the document type, category, owner or source reference.
   */
  async uploadLeaveEvidence(
    branchId: string,
    validUntil: string,
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
    kind: 'LeaveEvidence' | 'MissionEvidence' = 'LeaveEvidence',
  ) {
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    if (
      !file ||
      !['application/pdf', 'image/png', 'image/jpeg'].includes(file.mimetype) ||
      file.size < 1 ||
      file.size > 10 * 1024 * 1024
    )
      throw new BadRequestException(
        'مدرک باید PDF یا تصویر و حداکثر ۱۰ مگابایت باشد.',
      );
    const options = await this.repository.options(
      [branchId],
      ['HUMAN_RESOURCES'],
    );
    const type = options.documentTypes.find((t) => t.code === 'HR_DOCUMENT');
    const category =
      options.categories.find((c) => c.code === 'GENERAL_ARCHIVE') ??
      options.categories[0];
    if (!type || !category)
      throw new ConflictException('نوع سند منابع انسانی تعریف نشده است.');
    const result = await this.upload(
      {
        validUntil,
        title:
          kind === 'MissionEvidence'
            ? 'مدرک هزینه مأموریت'
            : 'مدرک مرخصی استعلاجی',
        documentTypeId: type.id,
        categoryId: category.id,
        branchId,
        ownerUserId: actor.userId,
        confidentiality: 'RESTRICTED',
        sourceModule: 'HUMAN_RESOURCES',
        sourceEntityType: kind,
        sourceEntityId: actor.userId,
        sourceDisplayLabel:
          kind === 'MissionEvidence' ? 'مدرک مأموریت' : 'مدرک مرخصی',
        versionNote: kind === 'MissionEvidence' ? 'مدرک مأموریت' : 'مدرک مرخصی',
      },
      file,
      {
        ...actor,
        permissions: [
          ...actor.permissions,
          'documents.hr.read',
          'documents.sensitive.read',
        ],
      },
      metadata,
    );
    return { id: result.data.id, name: file.originalname };
  }

  async assertLeaveEvidence(
    ids: readonly string[],
    branchId: string,
    ownerId: string,
    kind: 'LeaveEvidence' | 'MissionEvidence' = 'LeaveEvidence',
  ) {
    if (ids.length > 5 || new Set(ids).size !== ids.length)
      throw new BadRequestException('حداکثر ۵ مدرک مجاز است.');
    for (const id of ids) {
      const row = await this.repository.findDetail(
        id,
        [branchId],
        true,
        ownerId,
      );
      if (
        !row ||
        row.ownerUserId !== ownerId ||
        row.branchId !== branchId ||
        row.sourceModule !== 'HUMAN_RESOURCES' ||
        row.sourceEntityType !== kind ||
        row.sourceEntityId !== ownerId ||
        row.confidentiality !== 'RESTRICTED' ||
        row.deletedAt ||
        row.archiveStatus !== 'ACTIVE'
      )
        throw new ForbiddenException('مدرک مرخصی متعلق به این درخواست نیست.');
    }
  }

  /** Caller has checked the exact leave/request association and authorized HR reviewer. */
  async downloadLeaveEvidence(
    id: string,
    branchId: string,
    actor: AuthenticatedActor,
    kind: 'LeaveEvidence' | 'MissionEvidence' = 'LeaveEvidence',
  ) {
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    const row = await this.repository.findDetail(
      id,
      [branchId],
      true,
      actor.userId,
    );
    if (
      !row ||
      row.sourceModule !== 'HUMAN_RESOURCES' ||
      row.sourceEntityType !== kind ||
      row.confidentiality !== 'RESTRICTED'
    )
      throw new NotFoundException();
    return this.download(
      id,
      {
        ...actor,
        permissions: [
          ...actor.permissions,
          'documents.hr.read',
          'documents.sensitive.read',
          'documents.file.read',
          'documents.download',
          'documents.sensitive.download',
        ],
      },
      {
        sensitiveReason:
          kind === 'MissionEvidence'
            ? 'بررسی مدرک مأموریت'
            : 'بررسی مدرک درخواست مرخصی',
      },
      {
        sourceModule: 'HUMAN_RESOURCES',
        sourceEntityType: kind,
        sourceEntityId: row.sourceEntityId!,
      },
    );
  }

  async uploadOwnWorkbenchFeedbackAttachment(
    input: {
      feedbackId: string;
      branchId: string;
      subject: string;
      anonymous: boolean;
    },
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<WorkbenchFeedbackAttachmentDocumentResult> {
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException('شعبه پیوست خارج از دسترسی شما است.');
    if (!file) throw new BadRequestException('انتخاب فایل پیوست الزامی است.');
    if (!['application/pdf', 'image/png', 'image/jpeg'].includes(file.mimetype))
      throw new UnsupportedMediaTypeException(
        'پیوست نظرسنجی باید PDF، PNG یا JPEG باشد.',
      );
    if (file.size < 1 || file.size > 10 * 1024 * 1024)
      throw new BadRequestException('حجم هر پیوست حداکثر ۱۰ مگابایت است.');

    const values = await this.repository.options(actor.branchIds, ['GENERAL']);
    const branch = values.branches.find(({ id }) => id === input.branchId);
    const owner = values.owners.find(({ id }) => id === actor.userId);
    const documentType = values.documentTypes.find(
      ({ code }) => code === 'WORKBENCH_FEEDBACK_ATTACHMENT',
    );
    const category = values.categories.find(
      ({ code }) => code === 'GENERAL_ARCHIVE',
    );
    if (!branch)
      throw new ForbiddenException('شعبه مجاز برای پیوست نظرسنجی پیدا نشد.');
    if (!owner || !documentType || !category)
      throw new ConflictException(
        'پیش‌نیاز ذخیره پیوست نظرسنجی در آرشیو اسناد کامل نیست.',
      );

    const title = `پیوست نظرسنجی: ${input.subject.trim()}`.slice(0, 240);
    const uploaded = await this.upload(
      {
        title,
        description: 'پیوست ثبت‌شده از بخش نظرسنجی میزکار',
        documentTypeId: documentType.id,
        categoryId: category.id,
        branchId: branch.id,
        ownerUserId: owner.id,
        confidentiality: input.anonymous ? 'RESTRICTED' : 'INTERNAL',
        sourceModule: 'WORKBENCH',
        sourceEntityType: 'WorkbenchFeedback',
        sourceEntityId: input.feedbackId,
        sourceDisplayLabel: input.subject.trim().slice(0, 240),
        versionNote: 'پیوست نظرسنجی',
      },
      file,
      actor,
      metadata,
    );
    return {
      id: uploaded.data.id,
      scanStatus: uploaded.data.currentVersion.scanStatus,
    };
  }

  async uploadOwnWorkbenchCalendarAttachment(
    input: { eventId: string; branchId: string; title: string },
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<WorkbenchFeedbackAttachmentDocumentResult> {
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException('شعبه پیوست خارج از دسترسی شما است.');
    if (!file) throw new BadRequestException('انتخاب فایل پیوست الزامی است.');
    if (!['application/pdf', 'image/png', 'image/jpeg'].includes(file.mimetype))
      throw new UnsupportedMediaTypeException(
        'پیوست رویداد باید PDF، PNG یا JPEG باشد.',
      );
    if (file.size < 1 || file.size > 10 * 1024 * 1024)
      throw new BadRequestException('حجم پیوست رویداد حداکثر ۱۰ مگابایت است.');
    const values = await this.repository.options(actor.branchIds, ['GENERAL']);
    const branch = values.branches.find(({ id }) => id === input.branchId);
    const owner = values.owners.find(({ id }) => id === actor.userId);
    const documentType = values.documentTypes.find(
      ({ code }) => code === 'WORKBENCH_FEEDBACK_ATTACHMENT',
    );
    const category = values.categories.find(
      ({ code }) => code === 'GENERAL_ARCHIVE',
    );
    if (!branch)
      throw new ForbiddenException('شعبه مجاز برای پیوست رویداد پیدا نشد.');
    if (!owner || !documentType || !category)
      throw new ConflictException(
        'پیش‌نیاز ذخیره پیوست رویداد در آرشیو اسناد کامل نیست.',
      );
    const title = `پیوست رویداد: ${input.title.trim()}`.slice(0, 240);
    const uploaded = await this.upload(
      {
        title,
        description: 'پیوست تقویم میزکار',
        documentTypeId: documentType.id,
        categoryId: category.id,
        branchId: branch.id,
        ownerUserId: owner.id,
        confidentiality: 'INTERNAL',
        sourceModule: 'WORKBENCH',
        sourceEntityType: 'WorkbenchCalendarEvent',
        sourceEntityId: input.eventId,
        sourceDisplayLabel: input.title.trim().slice(0, 240),
        versionNote: 'پیوست رویداد',
      },
      file,
      actor,
      metadata,
    );
    return {
      id: uploaded.data.id,
      scanStatus: uploaded.data.currentVersion.scanStatus,
    };
  }

  /**
   * Narrow owner-only boundary for an internal message attachment. The caller
   * cannot choose the document type, category, owner or source reference.
   */
  async uploadOwnMessagingAttachment(
    input: {
      branchId: string;
      clientRequestId: string;
      conversationTitle: string;
    },
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<MessagingAttachmentDocumentResult> {
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException('شعبه پیوست خارج از دسترسی شما است.');
    if (!file) throw new BadRequestException('انتخاب فایل پیوست الزامی است.');
    if (!receiptFileSupported(file.originalname, file.mimetype))
      throw new UnsupportedMediaTypeException(
        'پیوست پیام باید تصویر، PDF یا فایل Excel باشد.',
      );
    if (file.size < 1 || file.size > 10 * 1024 * 1024)
      throw new BadRequestException('حجم هر پیوست حداکثر ۱۰ مگابایت است.');

    const values = await this.repository.options(actor.branchIds, ['GENERAL']);
    const branch = values.branches.find(({ id }) => id === input.branchId);
    const owner = values.owners.find(({ id }) => id === actor.userId);
    const documentType = values.documentTypes.find(
      ({ code }) => code === 'WORKBENCH_FEEDBACK_ATTACHMENT',
    );
    const category = values.categories.find(
      ({ code }) => code === 'GENERAL_ARCHIVE',
    );
    if (!branch)
      throw new ForbiddenException('شعبه مجاز برای پیوست پیام پیدا نشد.');
    if (!owner || !documentType || !category)
      throw new ConflictException(
        'پیش‌نیاز ذخیره پیوست پیام در آرشیو اسناد کامل نیست.',
      );

    const title = `پیوست پیام: ${input.conversationTitle.trim()}`.slice(0, 240);
    const uploaded = await this.upload(
      {
        title,
        description: 'پیوست ثبت‌شده از پیام‌رسان داخلی میزکار',
        documentTypeId: documentType.id,
        categoryId: category.id,
        branchId: branch.id,
        ownerUserId: owner.id,
        confidentiality: 'INTERNAL',
        sourceModule: 'MESSAGING',
        sourceEntityType: 'MessagingMessage',
        sourceEntityId: input.clientRequestId,
        sourceDisplayLabel: input.conversationTitle.trim().slice(0, 240),
        versionNote: 'پیوست پیام داخلی',
      },
      file,
      actor,
      metadata,
    );
    return {
      id: uploaded.data.id,
      scanStatus: uploaded.data.currentVersion.scanStatus,
    };
  }

  /**
   * Messaging verifies conversation membership and message linkage first. The owner
   * permits delivery without waiting for antivirus; known infected/quarantined
   * files remain blocked. This exception never changes general archive access.
   */
  async downloadMessagingAttachment(
    documentId: string,
    branchId: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<DocumentFileDelivery> {
    if (!actor.branchIds.includes(branchId))
      throw new ForbiddenException('شعبه پیوست خارج از دسترسی شما است.');
    const row = await this.repository.findDetail(documentId, [branchId]);
    if (!row || !row.currentVersion)
      throw new NotFoundException('پیوست پیام پیدا نشد.');
    const allowed =
      row.branchId === branchId &&
      row.sourceModule === 'MESSAGING' &&
      row.sourceEntityType === 'MessagingMessage' &&
      Boolean(row.sourceEntityId) &&
      row.documentType.domain === 'GENERAL' &&
      row.confidentiality === 'INTERNAL' &&
      row.archiveStatus === 'ACTIVE' &&
      row.deletedAt === null &&
      !row.requiresStepUpVerification &&
      [
        'CLEAN',
        'PENDING_SCAN',
        'AWAITING_ANTIVIRUS_ADAPTER',
        'SCAN_FAILED',
      ].includes(row.currentVersion.scanStatus);
    await this.repository.appendAudit({
      documentId: row.id,
      versionId: row.currentVersion.id,
      actorUserId: actor.userId,
      actorBranchId: branchId,
      action: 'documents.messaging.download',
      outcome: allowed ? 'SUCCESS' : 'FAILURE',
      reason: allowed ? null : 'MESSAGING_ATTACHMENT_POLICY_DENIED',
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });
    if (!allowed) throw new ForbiddenException('دریافت این پیوست مجاز نیست.');
    return {
      stream: await this.storage.openQuarantined(
        row.currentVersion.storageObjectKey,
        Number(row.currentVersion.sizeBytes),
      ),
      fileName: row.currentVersion.safeDownloadName,
      mimeType: row.currentVersion.detectedMimeType,
      sizeBytes: Number(row.currentVersion.sizeBytes),
    };
  }

  async previewOwnProfilePhoto(
    documentId: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<DocumentFileDelivery> {
    const row = await this.findVisibleDetail(documentId, actor);
    const ownsProfileReference = row?.relations.some(
      (relation) =>
        relation.relationType === 'PRIMARY_CASE' &&
        relation.sourceModule === 'WORKBENCH' &&
        relation.sourceEntityType === 'IamProfile' &&
        relation.sourceEntityId === actor.userId,
    );
    if (
      !row ||
      row.ownerUserId !== actor.userId ||
      row.documentType.domain !== 'BRAND' ||
      !ownsProfileReference
    )
      throw new ForbiddenException('مشاهده این عکس پروفایل مجاز نیست.');
    return this.preview(
      documentId,
      profilePhotoActor(actor, 'documents.file.read'),
      metadata,
    );
  }

  /** The messaging caller has already authorized the shared conversation. */
  async previewMessagingProfilePhoto(
    documentId: string,
    ownerUserId: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<DocumentFileDelivery> {
    const row = await this.repository.findProfilePhoto(documentId, ownerUserId);
    if (
      !row ||
      row.documentType.domain !== 'BRAND' ||
      row.confidentiality !== 'INTERNAL' ||
      row.requiresStepUpVerification ||
      !row.relations.some(
        (relation) =>
          relation.relationType === 'PRIMARY_CASE' &&
          relation.sourceModule === 'WORKBENCH' &&
          relation.sourceEntityType === 'IamProfile' &&
          relation.sourceEntityId === ownerUserId,
      )
    )
      throw new NotFoundException('عکس پروفایل ثبت نشده است.');
    return this.previewFile(
      documentId,
      profilePhotoActor(actor, 'documents.file.read'),
      metadata,
      row,
      'MESSAGING_PROFILE_PHOTO',
    );
  }

  async favorites(actor: AuthenticatedActor) {
    const rows = await this.repository.favoriteDocuments(
      actor.userId,
      actor.branchIds,
      allowedDocumentDomains(actor.permissions),
      actor.permissions.includes('documents.sensitive.read'),
      actor.userId,
    );
    return { data: rows.map((row) => mapListItem(row, actor)) };
  }

  async setFavorite(id: string, favorite: boolean, actor: AuthenticatedActor) {
    if (!favorite) {
      await this.repository.setFavorite(actor.userId, id, false);
      return { data: { documentId: id, favorite } };
    }
    const row = await this.findVisibleDetail(id, actor);
    if (
      !row ||
      !allowedDocumentDomains(actor.permissions).includes(
        row.documentType.domain,
      )
    )
      throw new NotFoundException('سند پیدا نشد.');
    await this.repository.setFavorite(actor.userId, id, favorite);
    return { data: { documentId: id, favorite } };
  }

  /**
   * Narrow owner boundary for Master Data brand images. It deliberately does
   * not grant access to the Documents catalogue; callers can only create an
   * image attached to the exact persisted Master Data source they provide.
   */
  async uploadMasterDataLogo(
    input: {
      branchId?: string;
      resource: string;
      recordId: string;
      title: string;
    },
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<MasterDataLogoDocumentResult> {
    this.assertPermission(actor.permissions, 'master_data.update');
    if (!file) throw new BadRequestException('انتخاب فایل لوگو الزامی است.');
    if (!['image/png', 'image/jpeg'].includes(file.mimetype))
      throw new UnsupportedMediaTypeException('لوگو باید PNG یا JPEG باشد.');
    if (file.size < 1 || file.size > MASTER_DATA_LOGO_MAX_BYTES)
      throw new BadRequestException('حجم لوگو باید حداکثر ۵ مگابایت باشد.');

    let values = await this.repository.options(actor.branchIds, ['BRAND']);
    const branch = input.branchId
      ? values.branches.find((item) => item.id === input.branchId)
      : values.branches[0];
    const owner = values.owners.find((item) => item.id === actor.userId);
    if (!branch || !owner)
      throw new ForbiddenException(
        'شعبه یا مالک مجاز برای بارگذاری لوگو مشخص نیست.',
      );
    if (
      !values.documentTypes.some(
        (item) => item.code === 'BRAND_ASSET_TEMPLATE',
      ) ||
      !values.categories.some((item) => item.code === 'BRAND_ASSETS')
    ) {
      if (
        !(await this.repository.ensureMasterDataLogoReferences(
          actor.userId,
          branch.id,
        ))
      )
        throw new ForbiddenException('مالک در شعبه انتخاب‌شده معتبر نیست.');
      values = await this.repository.options(actor.branchIds, ['BRAND']);
    }
    const documentType = values.documentTypes.find(
      (item) => item.code === 'BRAND_ASSET_TEMPLATE',
    );
    const category = values.categories.find(
      (item) => item.code === 'BRAND_ASSETS',
    );
    if (!documentType || !category)
      throw new ConflictException(
        'پیش‌نیاز بارگذاری لوگو در آرشیو اسناد کامل نیست.',
      );

    const versionNote = masterDataLogoMarker(file);
    const duplicate = await this.repository.findMasterDataLogoDuplicate({
      branchId: branch.id,
      resource: input.resource,
      recordId: input.recordId,
      versionNote,
      actorUserId: actor.userId,
    });
    if (
      duplicate?.currentVersion &&
      !['INFECTED', 'QUARANTINED'].includes(duplicate.currentVersion.scanStatus)
    ) {
      try {
        // A saved metadata reference is not proof that its encrypted object
        // survived a storage move. Never reuse a missing or corrupt object.
        await this.storage.verifyQuarantined(
          duplicate.currentVersion.storageObjectKey,
          Number(duplicate.currentVersion.sizeBytes),
        );
        return {
          id: duplicate.id,
          reused: true,
          scanStatus: duplicate.currentVersion.scanStatus,
        };
      } catch (error) {
        if (!(
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        ))
          throw error;
        // Replace a missing object through normal upload/scan/attach flow.
      }
    }

    const uploaded = await this.upload(
      {
        title: input.title.trim() || `لوگوی ${input.resource}`,
        documentTypeId: documentType.id,
        categoryId: category.id,
        branchId: branch.id,
        ownerUserId: owner.id,
        confidentiality: 'INTERNAL',
        sourceModule: 'master-data',
        sourceEntityType: input.resource,
        sourceEntityId: input.recordId,
        sourceDisplayLabel: input.title.trim() || `لوگوی ${input.resource}`,
        versionNote,
      },
      file,
      brandDocumentActor(actor),
      metadata,
      masterDataLogoScanExemption,
    );
    return {
      id: uploaded.data.id,
      reused: false,
      scanStatus: uploaded.data.currentVersion.scanStatus,
    };
  }

  async uploadSystemContractTemplate(
    input: { title: string },
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<SystemContractTemplateDocumentResult> {
    this.assertPermission(actor.permissions, 'system.settings.manage');
    if (!file) throw new BadRequestException('انتخاب فایل قالب الزامی است.');
    const title = input.title?.trim();
    if (!title || title.length < 2 || title.length > 240)
      throw new BadRequestException('نام قالب باید بین ۲ تا ۲۴۰ نویسه باشد.');

    const scopedActor = systemContractTemplateActor(actor);
    const values = await this.repository.options(actor.branchIds, ['BRAND']);
    const branch = values.branches[0];
    const owner = values.owners.find((item) => item.id === actor.userId);
    const documentType = values.documentTypes.find(
      (item) => item.code === 'BRAND_ASSET_TEMPLATE',
    );
    const category = values.categories.find(
      (item) => item.code === 'BRAND_ASSETS',
    );
    if (!branch)
      throw new ForbiddenException('شعبه مجاز برای بارگذاری قالب مشخص نیست.');
    if (!owner || !documentType || !category)
      throw new ConflictException(
        'پیش‌نیاز ذخیره قالب قرارداد در آرشیو اسناد کامل نیست.',
      );

    const uploaded = await this.upload(
      {
        title,
        description: 'قالب قرارداد ثبت‌شده در مدیریت سیستم',
        documentTypeId: documentType.id,
        categoryId: category.id,
        branchId: branch.id,
        ownerUserId: owner.id,
        confidentiality: 'INTERNAL',
        sourceModule: 'SYSTEM_MANAGEMENT',
        sourceEntityType: 'SalesContractTemplate',
        sourceEntityId: randomUUID(),
        sourceDisplayLabel: title,
        versionNote: 'قالب قرارداد و الحاقیه',
      },
      file,
      scopedActor,
      metadata,
    );
    return {
      id: uploaded.data.id,
      originalFileName: uploaded.data.currentVersion.originalFileName,
      scanStatus: uploaded.data.currentVersion.scanStatus,
      sizeBytes: uploaded.data.currentVersion.sizeBytes,
    };
  }

  /** Internal owner boundary: caller resolves an enabled site's attached tour image first. */
  async previewWebsiteTourImage(
    documentId: string,
    branchId: string,
    actor: AuthenticatedActor,
  ): Promise<DocumentFileDelivery> {
    if (
      !canSelectForWorkflow(actor, 'sales') ||
      !actor.branchIds.includes(branchId)
    )
      throw new ForbiddenException();
    const row = await this.repository.findDetail(documentId, [branchId]);
    if (
      !row ||
      row.branchId !== branchId ||
      row.archiveStatus !== 'ACTIVE' ||
      row.documentType.domain !== 'BRAND' ||
      !['PUBLIC', 'INTERNAL'].includes(row.confidentiality) ||
      row.requiresStepUpVerification ||
      !row.currentVersion ||
      row.currentVersion.scanStatus !== 'CLEAN' ||
      !['image/png', 'image/jpeg'].includes(
        row.currentVersion.detectedMimeType,
      ) ||
      Number(row.currentVersion.sizeBytes) < 1 ||
      Number(row.currentVersion.sizeBytes) > 5 * 1024 * 1024
    )
      throw new ForbiddenException();
    return this.previewFile(
      row.id,
      brandDocumentActor(actor, 'documents.file.read'),
      {},
      row,
    );
  }

  /** Explicit owner-approved shared airline branding; no HTTP or general file access grant. */
  async previewWebsiteAirlineLogo(
    input: { documentId: string; airlineId: string },
    actor: AuthenticatedActor,
  ): Promise<DocumentFileDelivery> {
    if (!canSelectForWorkflow(actor, 'sales')) throw new ForbiddenException();
    const source = await this.repository.websiteAirlineLogoSource(
      input.documentId,
      input.airlineId,
    );
    if (!source?.currentVersionId) throw new ForbiddenException();
    const result = await this.previewMasterDataLogo(
      {
        documentId: input.documentId,
        resource: 'airlines',
        recordId: input.airlineId,
        workflow: 'sales',
      },
      { ...actor, branchIds: [source.branchId] },
      {},
    );
    try {
      const current = await this.repository.websiteAirlineLogoSource(
        input.documentId,
        input.airlineId,
      );
      if (
        !current ||
        current.currentVersionId !== source.currentVersionId ||
        current.branchId !== source.branchId
      )
        throw new ConflictException();
      await this.repository.appendAudit({
        documentId: input.documentId,
        versionId: source.currentVersionId,
        actorUserId: actor.userId,
        actorBranchId: source.branchId,
        action: 'documents.airline.website.export',
        outcome: 'SUCCESS',
        reason: 'OWNER_APPROVED_WEBSITE_AIRLINE_BRAND',
        ipSummary: '',
        userAgentSummary: '',
      });
    } catch (error) {
      result.stream.destroy();
      throw error;
    }
    return {
      stream: result.stream,
      mimeType: result.mimeType,
      sizeBytes: result.sizeBytes,
      fileName: 'airline-logo',
    };
  }

  /** Reads only the active BRAND image attached to this exact Master Data row. */
  async previewMasterDataLogo(
    input: {
      documentId: string;
      resource: string;
      recordId: string;
      workflow?: string;
    },
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<DocumentFileDelivery> {
    if (input.workflow) {
      if (
        input.resource !== 'airlines' ||
        !canSelectForWorkflow(actor, input.workflow)
      )
        throw new ForbiddenException();
    } else this.assertPermission(actor.permissions, 'master_data.read');
    const row = await this.repository.findDetail(
      input.documentId,
      actor.branchIds,
    );
    const ownsReference = row?.relations.some(
      (relation) =>
        relation.relationType === 'PRIMARY_CASE' &&
        relation.sourceModule === 'master-data' &&
        relation.sourceEntityType === input.resource &&
        relation.sourceEntityId === input.recordId,
    );
    if (
      !row ||
      row.archiveStatus !== 'ACTIVE' ||
      row.documentType.domain !== 'BRAND' ||
      row.confidentiality !== 'INTERNAL' ||
      !row.currentVersion ||
      Number(row.currentVersion.sizeBytes) < 1 ||
      Number(row.currentVersion.sizeBytes) > MASTER_DATA_LOGO_MAX_BYTES ||
      !ownsReference
    )
      throw new ForbiddenException('لوگوی این رکورد قابل مشاهده نیست.');
    try {
      const file = await this.previewFile(
        row.id,
        brandDocumentActor(actor, 'documents.file.read'),
        metadata,
        row,
      );
      return input.resource === 'airlines'
        ? airlineEmblem(file, row.currentVersion.sha256)
        : file;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        throw new NotFoundException(
          'فایل لوگو در آرشیو موجود نیست؛ لوگو را دوباره بارگذاری کنید.',
        );
      throw error;
    }
  }

  /** Internal use only: caller resolves the saved logo after contract access and Finance release checks. */
  async previewReleasedTravelLogo(
    documentId: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<DocumentFileDelivery> {
    const row = await this.repository.findDetail(documentId, actor.branchIds);
    if (
      !row ||
      row.archiveStatus !== 'ACTIVE' ||
      row.documentType.domain !== 'BRAND' ||
      row.confidentiality !== 'INTERNAL' ||
      !row.currentVersion ||
      Number(row.currentVersion.sizeBytes) < 1 ||
      Number(row.currentVersion.sizeBytes) > MASTER_DATA_LOGO_MAX_BYTES
    )
      throw new ForbiddenException('لوگوی این رکورد قابل مشاهده نیست.');
    return this.previewFile(
      row.id,
      brandDocumentActor(actor, 'documents.file.read'),
      metadata,
      row,
    );
  }

  /** Archives only the BRAND document related to the supplied Master Data row. */
  async archiveMasterDataLogo(
    input: { documentId: string; resource: string; recordId: string },
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<void> {
    this.assertPermission(actor.permissions, 'master_data.update');
    const row = await this.findVisibleDetail(input.documentId, actor);
    if (!row || row.archiveStatus !== 'ACTIVE') return;
    const ownsReference = row.relations.some(
      (relation) =>
        relation.relationType === 'PRIMARY_CASE' &&
        relation.sourceModule === 'master-data' &&
        relation.sourceEntityType === input.resource &&
        relation.sourceEntityId === input.recordId,
    );
    if (row.documentType.domain !== 'BRAND' || !ownsReference)
      throw new ForbiddenException('لوگوی انتخاب‌شده متعلق به این رکورد نیست.');
    await this.archive(
      row.id,
      {
        reason: 'حذف یا جایگزینی لوگوی مرجع اطلاعات پایه',
        version: row.version,
      },
      brandDocumentActor(actor, 'documents.delete'),
      metadata,
    );
  }

  /** Public reference-only lookup; file contents and metadata stay inside Documents. */
  async organizationVersionReferences(
    versionIds: readonly string[],
    organizationId: string,
    branchId: string,
    actor: AuthenticatedActor,
  ) {
    if (!actor.branchIds.includes(branchId))
      throw new ForbiddenException('شعبه سند در دامنه دسترسی نیست.');
    if (
      ![
        'documents.list',
        'documents.organization.read',
        'documents.metadata.read',
      ].every((code) =>
        actor.permissions.includes(code as (typeof actor.permissions)[number]),
      )
    )
      return [];
    if (versionIds.length > 200)
      throw new BadRequestException(
        'تعداد نسخه‌های درخواست‌شده بیش از حد مجاز است.',
      );
    if (!versionIds.length) return [];
    return this.repository.organizationVersionReferences(
      versionIds,
      organizationId,
      branchId,
      actor.permissions.includes('documents.sensitive.read'),
    );
  }

  /** Opaque owner mapping used only to restore already stored organization proof IDs. */
  async organizationProofVersionReferences(
    versionIds: readonly string[],
    organizationId: string,
    branchId: string,
    actor: AuthenticatedActor,
  ) {
    if (!actor.branchIds.includes(branchId))
      throw new ForbiddenException('شعبه سند در دامنه دسترسی نیست.');
    for (const permission of [
      'documents.list',
      'documents.organization.read',
      'documents.metadata.read',
    ] as const)
      this.assertPermission(actor.permissions, permission);
    if (versionIds.length > 200)
      throw new BadRequestException(
        'تعداد نسخه‌های درخواست‌شده بیش از حد مجاز است.',
      );
    if (!versionIds.length) return [];
    const rows = await this.repository.organizationProofVersionReferences(
      versionIds,
      organizationId,
      branchId,
      actor.permissions.includes('documents.sensitive.read'),
    );
    if (
      rows.length < new Set(versionIds).size &&
      !actor.permissions.includes('documents.sensitive.read')
    )
      throw new ForbiddenException({
        code: 'B2B_DOCUMENT_REFERENCE_PERMISSION_DENIED',
        message: 'مجوز مشاهده مرجع اسناد حساس کافی نیست.',
      });
    return rows;
  }

  /** Authoritative proof validation. Only opaque IDs are returned to B2B. */
  async assertOrganizationProofReference(
    input: {
      documentId: string;
      organizationId: string;
      branchId: string;
      expectedVersionId?: string | null;
      allowPendingScan?: boolean;
      confidentialGrantToken?: string;
    },
    actor: AuthenticatedActor,
  ) {
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException('شعبه سند در دامنه دسترسی نیست.');
    for (const permission of [
      'documents.list',
      'documents.organization.read',
      'documents.metadata.read',
    ] as const)
      this.assertPermission(actor.permissions, permission);
    const row = await this.repository.findDetail(
      input.documentId,
      [input.branchId],
      true,
      actor.userId,
    );
    const related = row?.relations.some(
      (relation) =>
        relation.relationType === 'PRIMARY_CASE' &&
        relation.sourceModule === 'master-data' &&
        relation.sourceEntityType === 'organizations' &&
        relation.sourceEntityId === input.organizationId,
    );
    if (
      !row ||
      !row.currentVersion ||
      row.archiveStatus !== 'ACTIVE' ||
      row.documentType.domain !== 'ORGANIZATION' ||
      !related
    )
      throw new ConflictException({
        code: 'B2B_DOCUMENT_REFERENCE_INVALID',
        message: 'سند مجاز و مرتبط با این سازمان و شعبه یافت نشد.',
      });
    if (
      ['CONFIDENTIAL', 'RESTRICTED'].includes(row.confidentiality) &&
      !actor.permissions.includes('documents.sensitive.read')
    )
      throw new ForbiddenException({
        code: 'B2B_DOCUMENT_SENSITIVE_PERMISSION_DENIED',
        message: 'مجوز مشاهده اسناد حساس برای این مدرک کافی نیست.',
      });
    if (row.confidentialAccessCodeHash)
      await this.assertConfidentialAccess(
        row,
        actor,
        input.confidentialGrantToken
          ? { confidentialAccessGrantToken: input.confidentialGrantToken }
          : {},
      );
    const validScan =
      row.currentVersion.scanStatus === 'CLEAN' ||
      (input.allowPendingScan === true &&
        ['PENDING_SCAN', 'AWAITING_ANTIVIRUS_ADAPTER'].includes(
          row.currentVersion.scanStatus,
        ));
    if (
      !validScan ||
      row.isIncomplete ||
      (row.validUntil !== null && row.validUntil.getTime() <= Date.now())
    )
      throw new ConflictException({
        code: 'B2B_DOCUMENT_NOT_READY',
        message: 'سند باید کامل، معتبر و دارای وضعیت امنیتی مجاز باشد.',
      });
    if (
      input.expectedVersionId &&
      input.expectedVersionId !== row.currentVersion.id
    )
      throw new ConflictException({
        code: 'B2B_DOCUMENT_VERSION_CHANGED',
        message: 'نسخه سند تغییر کرده است؛ پیش‌نویس را بازبینی کنید.',
      });
    return { documentId: row.id, versionId: row.currentVersion.id };
  }

  private incomingActor(actor: AuthenticatedActor): AuthenticatedActor {
    return {
      ...actor,
      permissions: [
        ...new Set([
          ...actor.permissions,
          'documents.list' as const,
          'documents.upload' as const,
          'documents.metadata.read' as const,
          'documents.file.read' as const,
          'documents.download' as const,
        ]),
      ],
    };
  }
  async incomingOptions(actor: AuthenticatedActor) {
    const result = await this.options(this.incomingActor(actor));
    return {
      data: {
        ...result.data,
        owners: actor.permissions.includes('documents.upload')
          ? result.data.owners
          : result.data.owners.filter((user) => user.id === actor.userId),
      },
    };
  }
  incomingList(query: DocumentListQueryV1, actor: AuthenticatedActor) {
    return this.list(
      { ...query, isIncomingLetter: true, archiveStatus: 'ACTIVE' },
      this.incomingActor(actor),
    );
  }
  incomingUpload(
    dto: DocumentUploadDto,
    file: UploadedDocumentFile | StagedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ) {
    return this.upload(
      {
        ...dto,
        isIncomingLetter: true,
        ownerUserId: actor.permissions.includes('documents.upload')
          ? dto.ownerUserId
          : actor.userId,
      },
      file,
      this.incomingActor(actor),
      metadata,
      'background',
    );
  }
  async incomingFile(
    id: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
    preview: boolean,
  ) {
    const scoped = this.incomingActor(actor);
    const row = await this.findVisibleDetail(id, actor);
    if (!row?.isIncomingLetter || row.archiveStatus !== 'ACTIVE')
      throw new NotFoundException('نامه یافت نشد.');
    return preview
      ? this.preview(id, scoped, metadata)
      : this.download(id, scoped, metadata);
  }

  financialJournalAttachmentIds(
    branchId: string,
    journalIds: string[],
    actor: AuthenticatedActor,
  ) {
    if (
      !journalIds.length ||
      !actor.branchIds.includes(branchId) ||
      !actor.permissions.includes('documents.list') ||
      !actor.permissions.includes('documents.finance.read')
    )
      return new Set<string>();
    return this.repository.financialJournalAttachmentIds(
      branchId,
      journalIds,
      actor.permissions.includes('documents.sensitive.read'),
    );
  }

  async list(query: DocumentListQueryV1, actor: AuthenticatedActor) {
    const sourceReference = [
      query.sourceModule,
      query.sourceEntityType,
      query.sourceEntityId,
    ];
    const suppliedSourceFields = sourceReference.filter(
      (value) => value !== undefined,
    ).length;
    const normalizedSourceReference = sourceReference.map((value) =>
      value?.trim(),
    );
    if (
      suppliedSourceFields !== 0 &&
      (!normalizedSourceReference[0] ||
        !normalizedSourceReference[1] ||
        (query.sourceEntityId !== undefined && !normalizedSourceReference[2]))
    ) {
      throw new BadRequestException({
        code: 'DOCUMENT_SOURCE_FILTER_INCOMPLETE',
        message: 'مرجع پرونده برای فیلتر اسناد باید کامل باشد.',
      });
    }
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(10, query.pageSize ?? 25));
    const sortBy = validSortFields.has(query.sortBy ?? 'updatedAt')
      ? (query.sortBy ?? 'updatedAt')
      : 'updatedAt';
    const normalized = {
      ...query,
      ...(query.search ? { search: query.search.trim().slice(0, 120) } : {}),
      ...(suppliedSourceFields >= 2
        ? {
            sourceModule: normalizedSourceReference[0]!,
            sourceEntityType: normalizedSourceReference[1]!,
            sourceEntityId: normalizedSourceReference[2]!,
          }
        : {}),
      page,
      pageSize,
      sortBy,
      sortDirection: query.sortDirection === 'asc' ? 'asc' : 'desc',
    } as const;
    const { rows, total } = await this.repository.list(
      normalized,
      actor.branchIds,
      allowedDocumentDomains(actor.permissions),
      actor.userId,
      actor.permissions.includes('documents.sensitive.read'),
    );
    return {
      data: rows.map((row) => mapListItem(row, actor)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async options(actor: AuthenticatedActor): Promise<DocumentOptionsResponseV1> {
    const [values, organizationBranches] = await Promise.all([
      this.repository.options(
        actor.branchIds,
        allowedDocumentDomains(actor.permissions),
      ),
      this.hrDirectory.documentBranches(actor),
    ]);
    const documentTypes = values.documentTypes.map((type) => ({
      id: type.id,
      code: type.code,
      name: type.name,
      domain: type.domain,
      defaultConfidentiality: type.defaultConfidentiality,
      allowedMimeTypes: documentMimeTypes(type.allowedMimeTypes),
      maxFileSizeBytes: Number(type.maxFileSizeBytes),
      requiresExpiry: type.requiresExpiry,
    }));
    const uploadPolicy = await this.configuredUploadPolicy(actor.branchIds[0]);
    return {
      data: {
        currentUserId: actor.userId,
        branches: values.branches,
        organizationBranches: organizationBranches.filter((branch) =>
          values.branches.some((allowed) => allowed.id === branch.branchId),
        ),
        documentTypes,
        categories: values.categories.map(({ id, code, name }) => ({
          id,
          code,
          name,
        })),
        owners: values.owners,
        uploadPolicy: {
          maxFileSizeBytes: Math.min(
            uploadPolicy.maxFileSizeBytes,
            ...documentTypes.map((type) => type.maxFileSizeBytes),
          ),
          allowedMimeTypes: [
            ...new Set(
              documentTypes.flatMap((type) =>
                documentMimeTypes(type.allowedMimeTypes),
              ),
            ),
          ].filter((mimeType) => uploadPolicy.allowedMimeTypes.has(mimeType)),
          antivirusAvailable: this.scanProcessor.available,
        },
      },
    };
  }

  async caseOptions(
    query: DocumentCaseOptionsQueryV1,
    actor: AuthenticatedActor,
  ): Promise<DocumentCaseOptionsResponseV1> {
    if (!actor.branchIds.includes(query.branchId)) {
      throw new ForbiddenException('شعبه انتخاب‌شده خارج از دسترسی کاربر است.');
    }
    const limit = Math.min(50, Math.max(10, query.limit ?? 20));
    const { rows, hasMore } = await this.repository.caseOptions({
      branchId: query.branchId,
      domains: allowedDocumentDomains(actor.permissions),
      includeSensitive: actor.permissions.includes('documents.sensitive.read'),
      search: query.search?.trim().slice(0, 120) ?? '',
      limit,
    });
    return {
      data: rows.map(({ id, displayLabel }) => ({ id, displayLabel })),
      meta: { hasMore, limit },
    };
  }

  async detail(
    id: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<{ data: DocumentDetailV1 }> {
    const row = await this.findVisibleDetail(id, actor);
    if (!row) throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);
    const confidentialAccessGranted = await this.hasConfidentialAccess(
      row,
      actor,
      metadata,
    );
    if (
      row.confidentiality === 'CONFIDENTIAL' &&
      row.confidentialAccessCodeHash &&
      !confidentialAccessGranted
    ) {
      await this.repository.appendAudit({
        documentId: row.id,
        ...(row.currentVersionId ? { versionId: row.currentVersionId } : {}),
        actorUserId: actor.userId,
        actorBranchId: row.branchId,
        action: 'documents.metadata.view',
        outcome: 'FAILURE',
        reason: 'CONFIDENTIAL_CODE_REQUIRED',
        ipSummary: summarizeIp(metadata.ipAddress),
        userAgentSummary: summarizeUserAgent(metadata.userAgent),
      });
      throw new ForbiddenException({
        code: 'DOCUMENT_CONFIDENTIAL_CODE_REQUIRED',
        message: 'برای مشاهدهٔ این سند، کد محرمانگی را وارد کنید.',
      });
    }
    await this.repository.appendAudit({
      documentId: row.id,
      ...(row.currentVersionId ? { versionId: row.currentVersionId } : {}),
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      action: 'documents.metadata.view',
      outcome: 'SUCCESS',
      reason: canRevealDocumentMetadata(row, actor, confidentialAccessGranted)
        ? metadata.sensitiveReason?.trim() || null
        : 'SENSITIVE_METADATA_MASKED',
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });
    return { data: this.mapDetail(row, actor, confidentialAccessGranted) };
  }

  private mapDetail(
    row: DocumentDetailRow,
    actor: AuthenticatedActor,
    confidentialAccessGranted = false,
  ): DocumentDetailV1 {
    const permissions = actor.permissions;
    const base = mapListItem(row, actor, confidentialAccessGranted);
    const sensitive =
      row.confidentiality === 'CONFIDENTIAL' ||
      row.confidentiality === 'RESTRICTED' ||
      (isWorkbenchFeedbackAttachment(row) && row.ownerUserId !== actor.userId);
    const revealMetadata = canRevealDocumentMetadata(
      row,
      actor,
      confidentialAccessGranted,
    );
    return {
      ...base,
      sourceModule: revealMetadata ? row.sourceModule : '',
      sourceEntityType: revealMetadata ? row.sourceEntityType : null,
      sourceEntityIdMasked: revealMetadata
        ? maskReference(row.sourceEntityId)
        : null,
      legalHoldActive: row.legalHoldActive,
      versions: row.versions.map((version) =>
        mapVersion(version, revealMetadata, revealMetadata),
      ),
      relations: revealMetadata
        ? row.relations.map((relation) => ({
            id: relation.id,
            relationType: relation.relationType,
            sourceModule: relation.sourceModule,
            sourceEntityType: relation.sourceEntityType,
            sourceEntityIdMasked:
              maskReference(relation.sourceEntityId) ?? '••••',
            displayLabel: relation.displayLabel,
          }))
        : [],
      capabilities: {
        ...base.capabilities,
        download:
          base.capabilities.download &&
          (!sensitive || permissions.includes('documents.sensitive.download')),
      },
    };
  }

  private assertPermission(
    permissions: readonly string[],
    permission: string,
  ): void {
    if (!permissions.includes(permission)) {
      throw new ForbiddenException('مجوز لازم برای این عملیات وجود ندارد.');
    }
  }

  private async findVisibleDetail(id: string, actor: AuthenticatedActor) {
    const row = await this.repository.findDetail(
      id,
      actor.branchIds,
      actor.permissions.includes('documents.sensitive.read'),
      actor.userId,
    );
    if (row) await this.financialWorkflow?.documentAccess(row, actor);
    return row;
  }

  private async findVisibleDetails(
    ids: readonly string[],
    actor: AuthenticatedActor,
  ) {
    const rows = await this.repository.findDetails(
      ids,
      actor.branchIds,
      actor.permissions.includes('documents.sensitive.read'),
      actor.userId,
    );
    for (const row of rows)
      await this.financialWorkflow?.documentAccess(row, actor);
    return rows;
  }

  async update(
    id: string,
    dto: DocumentUpdateDto,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<{ data: DocumentDetailV1 }> {
    this.assertPermission(actor.permissions, 'documents.metadata.update');
    const row = await this.findVisibleDetail(id, actor);
    if (!row) throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);
    await this.assertConfidentialAccess(row, actor, metadata);
    if (
      row.sourceModule === 'WORKBENCH' &&
      row.sourceEntityType === 'WorkbenchFeedback'
    ) {
      throw new ForbiddenException('ویرایش پیوست نظرسنجی مجاز نیست.');
    }
    if (row.archiveStatus === 'DELETED') {
      throw new ConflictException('سند حذف‌شده قابل ویرایش نیست.');
    }
    if (
      row.confidentialAccessCodeHash &&
      dto.confidentiality !== 'CONFIDENTIAL'
    ) {
      throw new BadRequestException(
        'تا زمانی که کد محرمانگی برقرار است، سطح سند قابل کاهش نیست.',
      );
    }
    if (
      dto.confidentiality === 'CONFIDENTIAL' &&
      !row.confidentialAccessCodeHash
    ) {
      throw new BadRequestException(
        'برای محرمانه‌کردن این سند، آن را با کد محرمانگی بارگذاری کنید.',
      );
    }
    if (row.documentType.requiresExpiry && !dto.validUntil) {
      throw new BadRequestException(
        'تاریخ اعتبار برای این نوع سند الزامی است.',
      );
    }
    const references = await this.repository.editReferences({
      categoryId: dto.categoryId,
      ownerUserId: dto.ownerUserId,
      branchId: row.branchId,
    });
    if (!references.category)
      throw new BadRequestException('دسته‌بندی معتبر نیست.');
    if (!references.owner)
      throw new BadRequestException('مالک در شعبه سند معتبر نیست.');
    const updated = await this.repository.updateMetadata({
      documentId: id,
      expectedVersion: dto.version,
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      categoryId: dto.categoryId,
      ownerUserId: dto.ownerUserId,
      confidentiality: dto.confidentiality,
      validUntil: dto.validUntil
        ? new Date(`${dto.validUntil.slice(0, 10)}T23:59:59.999Z`)
        : null,
      isIncomplete: dto.isIncomplete,
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });
    if (!updated) {
      throw new ConflictException(
        'سند هم‌زمان تغییر کرده است؛ اطلاعات را دوباره باز کنید.',
      );
    }
    return {
      data: this.mapDetail(
        updated,
        actor,
        Boolean(row.confidentialAccessCodeHash),
      ),
    };
  }

  async archive(
    id: string,
    dto: DocumentArchiveActionDto,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<{ data: DocumentDetailV1 }> {
    this.assertPermission(actor.permissions, 'documents.delete');
    const row = await this.findVisibleDetail(id, actor);
    if (!row) throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);
    await this.assertConfidentialAccess(row, actor, metadata);
    if (row.archiveStatus !== 'ACTIVE') {
      throw new ConflictException('فقط سند فعال قابل آرشیو است.');
    }
    const updated = await this.repository.changeArchiveStatus({
      documentId: id,
      expectedVersion: dto.version,
      expectedStatus: 'ACTIVE',
      nextStatus: 'ARCHIVED',
      action: 'documents.archive',
      reason: (dto.reason ?? '').trim(),
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      ownerUserId: row.ownerUserId,
      documentTitle: row.title,
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });
    if (!updated) throw new ConflictException('سند هم‌زمان تغییر کرده است.');
    return {
      data: this.mapDetail(
        updated,
        actor,
        Boolean(row.confidentialAccessCodeHash),
      ),
    };
  }

  async restore(
    id: string,
    dto: DocumentArchiveActionDto,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<{ data: DocumentDetailV1 }> {
    this.assertPermission(actor.permissions, 'documents.restore');
    const row = await this.findVisibleDetail(id, actor);
    if (!row) throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);
    await this.assertConfidentialAccess(row, actor, metadata);
    if (row.archiveStatus !== 'ARCHIVED') {
      throw new ConflictException('فقط سند آرشیوشده قابل بازیابی است.');
    }
    if (row.legalHoldActive) {
      throw new ConflictException('به‌دلیل توقف حقوقی، بازیابی مجاز نیست.');
    }
    const updated = await this.repository.changeArchiveStatus({
      documentId: id,
      expectedVersion: dto.version,
      expectedStatus: 'ARCHIVED',
      nextStatus: 'ACTIVE',
      action: 'documents.restore',
      reason: (dto.reason ?? '').trim(),
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      ownerUserId: row.ownerUserId,
      documentTitle: row.title,
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });
    if (!updated) throw new ConflictException('سند هم‌زمان تغییر کرده است.');
    return {
      data: this.mapDetail(
        updated,
        actor,
        Boolean(row.confidentialAccessCodeHash),
      ),
    };
  }

  async bulk(
    dto: DocumentBulkActionInputV1,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<DocumentBulkActionResponseV1> {
    const ids = [...new Set(dto.ids)];
    const permission =
      dto.action === 'ARCHIVE'
        ? 'documents.delete'
        : dto.action === 'RESTORE'
          ? 'documents.restore'
          : 'documents.metadata.update';
    this.assertPermission(actor.permissions, permission);
    const rows = await this.findVisibleDetails(ids, actor);
    if (rows.length !== ids.length) {
      throw new NotFoundException('یک یا چند سند انتخاب‌شده پیدا نشد.');
    }
    for (const row of rows) {
      this.assertDomain(row.documentType.domain, actor.permissions);
      await this.assertConfidentialAccess(row, actor, metadata);
      if (dto.action === 'ARCHIVE' && row.archiveStatus !== 'ACTIVE') {
        throw new ConflictException('همه اسناد انتخاب‌شده باید فعال باشند.');
      }
      if (dto.action === 'RESTORE' && row.archiveStatus !== 'ARCHIVED') {
        throw new ConflictException(
          'همه اسناد انتخاب‌شده باید آرشیوشده باشند.',
        );
      }
      if (dto.action === 'RESTORE' && row.legalHoldActive) {
        throw new ConflictException(
          'یکی از اسناد انتخاب‌شده دارای توقف حقوقی است.',
        );
      }
    }
    try {
      const updatedCount = await this.repository.bulkAction({
        rows,
        action: dto.action,
        reason: (dto.reason ?? '').trim(),
        actorUserId: actor.userId,
        ipSummary: summarizeIp(metadata.ipAddress),
        userAgentSummary: summarizeUserAgent(metadata.userAgent),
      });
      return { data: { updatedCount } };
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'DOCUMENT_VERSION_CONFLICT'
      ) {
        throw new ConflictException(
          'یکی از اسناد هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',
        );
      }
      throw error;
    }
  }

  async permanentlyDelete(
    id: string,
    dto: DocumentDeleteDto,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata = {},
  ): Promise<void> {
    this.assertPermission(actor.permissions, 'documents.delete');
    const row = await this.findVisibleDetail(id, actor);
    if (!row) throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);
    await this.assertConfidentialAccess(row, actor, metadata);
    if (row.legalHoldActive) {
      throw new ConflictException(
        'سند دارای توقف حقوقی است و حذف دائمی آن مجاز نیست.',
      );
    }
    if (!isOptionalOperationReason(dto.reason)) {
      throw new BadRequestException('دلیل حذف دائمی الزامی است.');
    }
    if (row.version !== dto.version) {
      throw new ConflictException(
        'سند هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',
      );
    }
    await Promise.all(
      row.versions.map((version) =>
        this.storage.removeQuarantined(version.storageObjectKey),
      ),
    );
    const deleted = await this.repository.permanentlyDelete({
      documentId: id,
      expectedVersion: dto.version,
      actorUserId: actor.userId,
      ownerUserId: row.ownerUserId,
      documentTitle: row.title,
    });
    if (!deleted) {
      throw new ConflictException(
        'سند هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',
      );
    }
  }

  private authorizeTourImage(actor: AuthenticatedActor, branchId: string) {
    if (
      !actor.branchIds.includes(branchId) ||
      (!actor.permissions.includes('ticket_catalog.manage') &&
        !actor.permissions.includes('ticket_catalog.tours.manage'))
    )
      throw new ForbiddenException();
  }

  async tourImageOptions(
    branchId: string,
    actor: AuthenticatedActor,
  ): Promise<DocumentOptionsResponseV1> {
    this.authorizeTourImage(actor, branchId);
    const [values, policy] = await Promise.all([
      this.repository.options([branchId], ['BRAND']),
      this.configuredUploadPolicy(branchId),
    ]);
    const branch = values.branches.find((item) => item.id === branchId);
    const owner = values.owners.find((item) => item.id === actor.userId);
    const type = values.documentTypes.find(
      (item) => item.code === 'BRAND_ASSET_TEMPLATE' && !item.requiresExpiry,
    );
    const category = values.categories.find(
      (item) => item.code === 'BRAND_ASSETS',
    );
    if (!branch || !owner || !type || !category)
      throw new BadRequestException(
        'امکان بارگذاری تصویر در این شعبه وجود ندارد.',
      );
    const allowedMimeTypes = documentMimeTypes(type.allowedMimeTypes).filter(
      (mime) =>
        previewableImageMimeTypes.has(mime) &&
        policy.allowedMimeTypes.has(mime),
    );
    return {
      data: {
        currentUserId: actor.userId,
        branches: [branch],
        owners: [owner],
        documentTypes: [
          {
            id: type.id,
            code: type.code,
            name: type.name,
            domain: type.domain,
            defaultConfidentiality: type.defaultConfidentiality,
            allowedMimeTypes,
            maxFileSizeBytes: Number(type.maxFileSizeBytes),
            requiresExpiry: type.requiresExpiry,
          },
        ],
        categories: [
          { id: category.id, code: category.code, name: category.name },
        ],
        uploadPolicy: {
          maxFileSizeBytes: Math.min(
            TOUR_IMAGE_MAX_BYTES,
            policy.maxFileSizeBytes,
          ),
          allowedMimeTypes,
          antivirusAvailable: this.scanProcessor.available,
        },
      },
    };
  }

  private async tourImageForEditor(
    documentId: string,
    branchId: string,
    actor: AuthenticatedActor,
    attached: boolean,
  ) {
    this.authorizeTourImage(actor, branchId);
    const row = await this.repository.findDetail(documentId, [branchId]);
    if (
      !row ||
      row.branchId !== branchId ||
      row.archiveStatus !== 'ACTIVE' ||
      row.documentType.domain !== 'BRAND' ||
      !['PUBLIC', 'INTERNAL'].includes(row.confidentiality) ||
      row.confidentialAccessCodeHash ||
      row.requiresStepUpVerification ||
      !row.currentVersion ||
      row.currentVersion.scanStatus !== 'CLEAN' ||
      !previewableImageMimeTypes.has(row.currentVersion.detectedMimeType) ||
      Number(row.currentVersion.sizeBytes) < 1 ||
      Number(row.currentVersion.sizeBytes) > TOUR_IMAGE_MAX_BYTES
    )
      return null;
    if (attached) return row;
    return row.ownerUserId === actor.userId &&
      row.confidentiality === 'PUBLIC' &&
      (await this.repository.isOwnedTourImageVersion(
        documentId,
        row.currentVersion.id,
        actor.userId,
        branchId,
      ))
      ? row
      : null;
  }

  async canAttachTourImage(
    documentId: string,
    branchId: string,
    actor: AuthenticatedActor,
    alreadyAttached: boolean,
  ) {
    return Boolean(
      await this.tourImageForEditor(
        documentId,
        branchId,
        actor,
        alreadyAttached,
      ),
    );
  }

  /** The Ticket Catalog must verify any existing attachment in its own branch. */
  async previewTourImage(
    documentId: string,
    branchId: string,
    actor: AuthenticatedActor,
    attached: boolean,
  ) {
    const row = await this.tourImageForEditor(
      documentId,
      branchId,
      actor,
      attached,
    );
    if (!row)
      throw new ForbiddenException('این تصویر قابل استفاده برای تور نیست.');
    return this.previewFile(
      row.id,
      brandDocumentActor(actor, 'documents.file.read'),
      {},
      row,
      'TOUR_IMAGE_EDITOR',
    );
  }

  uploadTourImage(
    dto: DocumentUploadDto,
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ) {
    this.authorizeTourImage(actor, dto.branchId);
    if (!file) throw new BadRequestException('انتخاب فایل الزامی است.');
    if (file.size < 1 || file.size > TOUR_IMAGE_MAX_BYTES)
      throw new BadRequestException('حجم تصویر بیشتر از حد مجاز است.');
    if (!previewableImageMimeTypes.has(file.mimetype))
      throw new UnsupportedMediaTypeException(
        'فقط تصویر PNG یا JPEG انتخاب کنید.',
      );

    return this.upload(
      {
        title: dto.title,
        branchId: dto.branchId,
        documentTypeId: dto.documentTypeId,
        categoryId: dto.categoryId,
        ownerUserId: actor.userId,
        confidentiality: 'PUBLIC',
      },
      file,
      brandDocumentActor(actor, 'documents.file.read'),
      metadata,
      sanitizedTourImage,
    );
  }

  async upload(
    dto: DocumentUploadDto,
    file: UploadedDocumentFile | StagedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
    scanPolicy?:
      | typeof masterDataLogoScanExemption
      | typeof sanitizedTourImage
      | 'background',
  ): Promise<{ data: DocumentDetailV1 }> {
    if (!file) throw new BadRequestException('انتخاب فایل الزامی است.');
    if (dto.isIncomingLetter && !dto.senderName?.trim()) {
      throw new BadRequestException('فرستنده را وارد کنید.');
    }
    if (!actor.branchIds.includes(dto.branchId)) {
      throw new ForbiddenException('شعبه انتخاب‌شده خارج از دسترسی کاربر است.');
    }
    const personalWorkbenchUpload =
      !dto.sourceRelationId &&
      dto.sourceModule === 'WORKBENCH' &&
      dto.sourceEntityType === 'WorkbenchPersonalDocument';
    if (
      personalWorkbenchUpload &&
      (dto.sourceEntityId !== actor.userId || dto.ownerUserId !== actor.userId)
    ) {
      throw new ForbiddenException(
        'سند شخصی باید به حساب خودتان تعلق داشته باشد.',
      );
    }
    const references = await this.repository.uploadReferences({
      documentTypeId: dto.documentTypeId,
      categoryId: dto.categoryId,
      ownerUserId: dto.ownerUserId,
      branchId: dto.branchId,
    });
    if (!references.documentType)
      throw new BadRequestException('نوع سند معتبر نیست.');
    this.assertDomain(references.documentType.domain, actor.permissions);
    if (!references.category)
      throw new BadRequestException('دسته‌بندی معتبر نیست.');
    if (!references.owner)
      throw new BadRequestException('مالک در شعبه انتخاب‌شده معتبر نیست.');
    if (!references.branch)
      throw new BadRequestException('شعبه انتخاب‌شده فعال نیست.');
    if (
      scanPolicy === sanitizedTourImage &&
      (references.documentType.code !== 'BRAND_ASSET_TEMPLATE' ||
        references.documentType.domain !== 'BRAND' ||
        references.category.code !== 'BRAND_ASSETS')
    )
      throw new BadRequestException('این تصویر قابل استفاده برای تور نیست.');
    const domains = allowedDocumentDomains(actor.permissions);
    const selectedCase = dto.sourceRelationId
      ? await this.repository.findCaseReference({
          relationId: dto.sourceRelationId,
          branchId: dto.branchId,
          domains,
          includeSensitive: actor.permissions.includes(
            'documents.sensitive.read',
          ),
        })
      : null;
    if (dto.sourceRelationId && !selectedCase) {
      throw new BadRequestException(
        'پرونده انتخاب‌شده معتبر یا در دسترس شما نیست.',
      );
    }
    const hasExplicitSource = Boolean(
      dto.sourceModule ||
      dto.sourceEntityType ||
      dto.sourceEntityId ||
      dto.sourceDisplayLabel,
    );
    const sourceReference =
      selectedCase ??
      (personalWorkbenchUpload
        ? {
            sourceModule: 'WORKBENCH',
            sourceEntityType: 'WorkbenchPersonalDocument',
            sourceEntityId: actor.userId,
            displayLabel: dto.title.trim(),
          }
        : hasExplicitSource
          ? {
              sourceModule: dto.sourceModule?.trim() ?? '',
              sourceEntityType: dto.sourceEntityType?.trim() ?? '',
              sourceEntityId: dto.sourceEntityId?.trim() ?? '',
              displayLabel: dto.sourceDisplayLabel?.trim() ?? '',
            }
          : null);
    if (
      sourceReference?.sourceModule === 'HUMAN_RESOURCES' &&
      sourceReference.sourceEntityType === 'Employee'
    ) {
      this.assertDomain('HUMAN_RESOURCES', actor.permissions);
      if (references.documentType.domain !== 'HUMAN_RESOURCES')
        throw new BadRequestException(
          'برای پرونده پرسنلی نوع سند منابع انسانی را انتخاب کنید.',
        );
      const employee = await this.hrDirectory.employee(
        sourceReference.sourceEntityId,
        dto.branchId,
        actor,
      );
      sourceReference.displayLabel = `${employee.name} · ${employee.personnelCode}`;
    }
    if (
      sourceReference &&
      (!sourceReference.sourceModule ||
        !sourceReference.sourceEntityType ||
        !sourceReference.sourceEntityId ||
        !sourceReference.displayLabel)
    ) {
      throw new BadRequestException('مشخصات پرونده مربوطه ناقص است.');
    }
    if (references.documentType.requiresExpiry && !dto.validUntil) {
      throw new BadRequestException(
        'تاریخ اعتبار برای این نوع سند الزامی است.',
      );
    }
    const staged = 'staged' in file ? file.staged : undefined;
    const prefix = 'buffer' in file ? file.buffer : file.staged.prefix;
    const zip = prefix[0] === 0x50 && prefix[1] === 0x4b;
    const ole = prefix[0] === 0xd0 && prefix[1] === 0xcf;
    const zipType =
      staged && zip
        ? await spreadsheetZipTypeFromRanges(file.size, (offset, length) =>
            this.storage.readQuarantinedRange(
              staged.objectKey,
              file.size,
              offset,
              length,
            ),
          )
        : undefined;
    const inspected =
      staged && (ole || (zip && zipType === undefined))
        ? await this.storage.readQuarantined(staged.objectKey, file.size)
        : prefix;
    const detectedMimeType = detectMimeType(inspected, file.mimetype, zipType);
    let sha256 =
      staged?.sha256 ?? createHash('sha256').update(prefix).digest('hex');
    const openXml = detectedMimeType.includes('openxmlformats');
    const uploadPolicy = await this.configuredUploadPolicy(dto.branchId);
    const maxDocumentSizeBytes = uploadPolicy.maxFileSizeBytes;
    const validation = validateUploadFile(
      {
        originalFileName: file.originalname,
        declaredMimeType: attachmentMimeType(file.originalname, file.mimetype),
        detectedMimeType,
        sizeBytes: file.size,
        sha256,
        magicBytes: [...prefix.subarray(0, 16)],
        ...(openXml
          ? { archiveEntryCount: 1, archiveUncompressedBytes: file.size }
          : {}),
      },
      maxDocumentSizeBytes,
    );
    if (
      !validation.valid ||
      !uploadPolicy.allowedMimeTypes.has(detectedMimeType) ||
      !documentMimeTypes(references.documentType.allowedMimeTypes).includes(
        detectedMimeType,
      ) ||
      file.size > Number(references.documentType.maxFileSizeBytes)
    ) {
      throw new BadRequestException({
        code: 'DOCUMENT_FILE_REJECTED',
        message: 'فایل با سیاست نوع سند سازگار نیست.',
        errors: validation.errors,
      });
    }
    let storedBuffer = 'buffer' in file ? file.buffer : undefined;
    let storedSizeBytes = file.size;
    if (scanPolicy === sanitizedTourImage) {
      if (
        !('buffer' in file) ||
        !previewableImageMimeTypes.has(detectedMimeType)
      )
        throw new UnsupportedMediaTypeException(
          'فقط تصویر PNG یا JPEG انتخاب کنید.',
        );
      let buffer: Buffer;
      try {
        const raster = sharp(file.buffer, {
          failOn: 'warning',
          limitInputPixels: 24_000_000,
        }).autoOrient();
        buffer = await (
          detectedMimeType === 'image/png'
            ? raster.png()
            : raster.jpeg({ quality: 92 })
        ).toBuffer();
      } catch {
        throw new BadRequestException(
          'آماده‌سازی تصویر انجام نشد؛ عکس دیگری انتخاب کنید.',
        );
      }
      if (
        buffer.length >
        Math.min(
          TOUR_IMAGE_MAX_BYTES,
          maxDocumentSizeBytes,
          Number(references.documentType.maxFileSizeBytes),
        )
      )
        throw new BadRequestException('حجم تصویر بیشتر از حد مجاز است.');
      storedBuffer = buffer;
      storedSizeBytes = buffer.length;
      sha256 = createHash('sha256').update(buffer).digest('hex');
    }
    const documentId = staged?.documentId ?? randomUUID();
    const versionId = randomUUID();
    const storageObjectKey =
      staged?.objectKey ?? `documents/${documentId}/v1/${randomUUID()}.bin`;
    const configuredAccess = this.settings
      ? await this.settings.json<{ classification?: unknown }>(
          'documents',
          'access',
          { branchId: dto.branchId },
          {},
        )
      : { value: {} as { classification?: unknown } };
    const confidentiality =
      dto.confidentiality ??
      confidentialityFromSetting(configuredAccess.value.classification) ??
      references.documentType.defaultConfidentiality;
    if (confidentiality === 'CONFIDENTIAL' && !dto.confidentialAccessCode) {
      throw new BadRequestException({
        code: 'DOCUMENT_CONFIDENTIAL_CODE_REQUIRED',
        message: 'برای سند محرمانه، کد شش‌رقمی تعیین کنید.',
      });
    }
    if (
      dto.confidentialAccessCode &&
      !/^\d{6}$/u.test(dto.confidentialAccessCode)
    ) {
      throw new BadRequestException('کد محرمانگی باید شش رقم باشد.');
    }
    if (confidentiality !== 'CONFIDENTIAL' && dto.confidentialAccessCode) {
      throw new BadRequestException(
        'کد محرمانگی فقط برای سند با دسترسی محرمانه قابل ثبت است.',
      );
    }
    const confidentialCode = dto.confidentialAccessCode
      ? await hashConfidentialCode(dto.confidentialAccessCode)
      : null;
    if (storedBuffer)
      await this.storage.putQuarantined(storageObjectKey, storedBuffer);
    let committed = false;
    try {
      const row = await this.repository.createUploaded({
        documentId,
        versionId,
        storageObjectKey,
        title: dto.title.trim(),
        senderName: dto.senderName?.trim() || null,
        isIncomingLetter: dto.isIncomingLetter ?? false,
        description: dto.description?.trim() || null,
        documentTypeId: references.documentType.id,
        categoryId: references.category.id,
        branchId: dto.branchId,
        ownerUserId: dto.ownerUserId,
        sourceModule: sourceReference?.sourceModule ?? 'DOCUMENTS',
        sourceEntityType: sourceReference?.sourceEntityType ?? null,
        sourceEntityId: sourceReference?.sourceEntityId ?? null,
        sourceDisplayLabel: sourceReference?.displayLabel ?? null,
        confidentiality,
        requiresStepUpVerification: dto.requiresStepUpVerification ?? false,
        confidentialAccessCodeHash: confidentialCode?.hash ?? null,
        confidentialAccessCodeSalt: confidentialCode?.salt ?? null,
        validUntil: dto.validUntil
          ? new Date(`${dto.validUntil.slice(0, 10)}T23:59:59.999Z`)
          : null,
        originalFileName: file.originalname,
        safeDownloadName: validation.safeFileName,
        detectedMimeType,
        extension: validation.extension,
        sizeBytes: storedSizeBytes,
        sha256,
        versionNote: dto.versionNote?.trim() || 'بارگذاری اولیه',
        actorUserId: actor.userId,
        actorBranchId: dto.branchId,
        ipSummary: summarizeIp(metadata.ipAddress),
        userAgentSummary: summarizeUserAgent(metadata.userAgent),
        ...(scanPolicy === masterDataLogoScanExemption
          ? { skipAntivirusForMasterDataLogo: true }
          : {}),
        ...(scanPolicy === sanitizedTourImage
          ? { sanitizedTourImage: true }
          : {}),
      });
      committed = true;
      if (staged) staged.retained = true;
      if (scanPolicy === undefined) {
        // Upload is already committed. A scanner/read failure must never
        // remove the private file needed by the durable scan retry.
        try {
          if (await this.scanProcessor.processVersion(versionId)) {
            const scanned = await this.repository.findDetail(
              documentId,
              actor.branchIds,
            );
            if (scanned) return { data: this.mapDetail(scanned, actor) };
          }
        } catch {
          // Leave the stored file and its scan job for the next worker poll.
        }
      }
      return { data: this.mapDetail(row, actor) };
    } catch (error) {
      if (!committed)
        await this.storage
          .removeQuarantined(storageObjectKey)
          .catch(() => undefined);
      throw error;
    }
  }

  private async configuredMaxFileSizeBytes(branchId?: string): Promise<number> {
    return (await this.configuredUploadPolicy(branchId)).maxFileSizeBytes;
  }

  private async configuredUploadPolicy(branchId?: string): Promise<{
    maxFileSizeBytes: number;
    allowedMimeTypes: ReadonlySet<string>;
  }> {
    const fallbackMimeTypes = new Set(
      Object.values(configuredMimeTypes).flat(),
    );
    if (!this.settings || !branchId)
      return {
        maxFileSizeBytes: MAX_DOCUMENT_SIZE_BYTES,
        allowedMimeTypes: fallbackMimeTypes,
      };
    const setting = await this.settings.json<{
      size?: unknown;
      types?: unknown;
    }>('documents', 'upload', { branchId }, {});
    const megabytes =
      typeof setting.value.size === 'number'
        ? setting.value.size
        : typeof setting.value.size === 'string'
          ? Number(setting.value.size)
          : Number.NaN;
    const maxFileSizeBytes =
      Number.isFinite(megabytes) && megabytes > 0
        ? Math.min(
            MAX_DOCUMENT_SIZE_BYTES,
            Math.max(1, Math.trunc(megabytes)) * 1024 * 1024,
          )
        : MAX_DOCUMENT_SIZE_BYTES;
    const tokens =
      typeof setting.value.types === 'string'
        ? setting.value.types
            .split(/[،,|]/u)
            .map((value) => value.trim().toUpperCase())
            .filter(Boolean)
        : [];
    const selected = tokens.flatMap(
      (token) => configuredMimeTypes[token] ?? [],
    );
    return {
      maxFileSizeBytes,
      allowedMimeTypes: new Set(selected.length ? selected : fallbackMimeTypes),
    };
  }

  async audit(
    id: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata = {},
  ) {
    const row = await this.findVisibleDetail(id, actor);
    if (!row) throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);
    const confidentialAccessGranted = await this.hasConfidentialAccess(
      row,
      actor,
      metadata,
    );
    if (
      row.confidentiality === 'CONFIDENTIAL' &&
      row.confidentialAccessCodeHash &&
      !confidentialAccessGranted
    ) {
      await this.auditAccessGrantFailure(
        row,
        actor,
        metadata,
        'CONFIDENTIAL_CODE_REQUIRED',
      );
      throw new ForbiddenException({
        code: 'DOCUMENT_CONFIDENTIAL_CODE_REQUIRED',
        message: 'برای مشاهدهٔ سابقهٔ این سند، کد محرمانگی را وارد کنید.',
      });
    }
    if (isWorkbenchFeedbackAttachment(row) && row.ownerUserId !== actor.userId)
      throw new NotFoundException('سند پیدا نشد.');
    const events = await this.repository.audit(id);
    return {
      data: events.map((event): DocumentAuditEventV1 => ({
        id: event.id,
        action: event.action,
        outcome: event.outcome,
        actor: event.actor,
        occurredAt: event.occurredAt.toISOString(),
        reason: event.reason,
        ipSummary: event.ipSummary,
        userAgentSummary: event.userAgentSummary,
      })),
    };
  }

  async organizationActivity(
    org: string,
    branch: string,
    actor: AuthenticatedActor,
    window: ActivityWindow,
  ) {
    if (
      !actor.permissions.includes('documents.audit.read') ||
      !actor.branchIds.includes(branch)
    )
      throw new ForbiddenException('مجوز تاریخچه اسناد یا شعبه را ندارید.');
    return this.repository.organizationActivity(
      org,
      branch,
      actor.permissions,
      window,
    );
  }

  async createAccessGrant(
    id: string,
    dto: DocumentAccessGrantDto,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<DocumentAccessGrantResponseV1> {
    const row = await this.findVisibleDetail(id, actor);
    if (!row || !row.currentVersion)
      throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);
    if (dto.purpose === 'CONFIDENTIAL_VIEW') {
      const state = await this.repository.confidentialAccessState(row.id);
      if (
        row.confidentiality !== 'CONFIDENTIAL' ||
        !state?.confidentialAccessCodeHash ||
        !state.confidentialAccessCodeSalt
      ) {
        throw new ConflictException('این سند کد محرمانگی ندارد.');
      }
      if (
        !(await this.repository.beginConfidentialAccessAttempt({
          documentId: row.id,
          actorUserId: actor.userId,
          actorBranchId: row.branchId,
          ipSummary: summarizeIp(metadata.ipAddress),
          userAgentSummary: summarizeUserAgent(metadata.userAgent),
        }))
      ) {
        await this.auditAccessGrantFailure(
          row,
          actor,
          metadata,
          'CONFIDENTIAL_CODE_LOCKED',
        );
        throw new ForbiddenException({
          code: 'DOCUMENT_CONFIDENTIAL_CODE_LOCKED',
          message: 'به‌دلیل چند تلاش ناموفق، ورود کد تا ۱۵ دقیقه بسته شده است.',
        });
      }
      const valid = await verifyConfidentialCode(
        dto.code,
        state.confidentialAccessCodeSalt,
        state.confidentialAccessCodeHash,
      );
      if (!valid) {
        await this.auditAccessGrantFailure(
          row,
          actor,
          metadata,
          'CONFIDENTIAL_CODE_INVALID',
        );
        throw new ForbiddenException({
          code: 'DOCUMENT_CONFIDENTIAL_CODE_INVALID',
          message: 'کد محرمانگی درست نیست.',
        });
      }
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 5 * 60_000);
      await this.repository.createAccessGrant({
        tokenHash: createHash('sha256').update(token, 'utf8').digest('hex'),
        documentId: row.id,
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        purpose: 'CONFIDENTIAL_VIEW',
        expiresAt,
      });
      await this.repository.appendAudit({
        documentId: row.id,
        versionId: row.currentVersion.id,
        actorUserId: actor.userId,
        actorBranchId: row.branchId,
        action: 'documents.access_grant.create',
        outcome: 'SUCCESS',
        reason: 'CONFIDENTIAL_VIEW',
        ipSummary: summarizeIp(metadata.ipAddress),
        userAgentSummary: summarizeUserAgent(metadata.userAgent),
      });
      return {
        data: {
          token,
          purpose: 'CONFIDENTIAL_VIEW',
          expiresAt: expiresAt.toISOString(),
        },
      };
    }
    if (!row.requiresStepUpVerification) {
      await this.auditAccessGrantFailure(
        row,
        actor,
        metadata,
        'STEP_UP_NOT_REQUIRED',
      );
      throw new ConflictException({
        code: 'DOCUMENT_STEP_UP_NOT_REQUIRED',
        message: 'این سند به اعتبارسنجی دومرحله‌ای نیاز ندارد.',
      });
    }
    const sensitive =
      row.confidentiality === 'CONFIDENTIAL' ||
      row.confidentiality === 'RESTRICTED';
    const hasPurposePermission =
      dto.purpose === 'PREVIEW'
        ? actor.permissions.includes('documents.file.read') &&
          (!sensitive || actor.permissions.includes('documents.sensitive.read'))
        : actor.permissions.includes('documents.file.read') &&
          actor.permissions.includes('documents.download') &&
          (!sensitive ||
            actor.permissions.includes('documents.sensitive.download'));
    const previewable =
      dto.purpose !== 'PREVIEW' ||
      previewableImageMimeTypes.has(row.currentVersion.detectedMimeType) ||
      row.currentVersion.detectedMimeType === 'application/pdf';
    if (
      !hasPurposePermission ||
      !previewable ||
      row.archiveStatus !== 'ACTIVE' ||
      !fileDeliveryScanAllowed(row.currentVersion.scanStatus)
    ) {
      await this.auditAccessGrantFailure(
        row,
        actor,
        metadata,
        'ACCESS_GRANT_POLICY_DENIED',
      );
      throw new ForbiddenException('دریافت مجوز نمایش این سند مجاز نیست.');
    }
    try {
      await this.iamStepUp.verifyStepUp(actor, dto.code, metadata);
    } catch (error) {
      await this.repository.appendAudit({
        documentId: row.id,
        versionId: row.currentVersion.id,
        actorUserId: actor.userId,
        actorBranchId: row.branchId,
        action: 'documents.access_grant.create',
        outcome: 'FAILURE',
        reason: 'STEP_UP_VERIFICATION_FAILED',
        ipSummary: summarizeIp(metadata.ipAddress),
        userAgentSummary: summarizeUserAgent(metadata.userAgent),
      });
      throw error;
    }
    const token = randomBytes(32).toString('base64url');
    const configuredAccess = this.settings
      ? await this.settings.json<{ link?: unknown }>(
          'documents',
          'access',
          { branchId: row.branchId },
          {},
        )
      : { value: {} as { link?: unknown } };
    const requestedMinutes = Number(configuredAccess.value.link);
    const accessMinutes =
      Number.isFinite(requestedMinutes) && requestedMinutes >= 1
        ? Math.min(30, Math.trunc(requestedMinutes))
        : 5;
    const expiresAt = new Date(Date.now() + accessMinutes * 60_000);
    await this.repository.createAccessGrant({
      tokenHash: createHash('sha256').update(token, 'utf8').digest('hex'),
      documentId: row.id,
      actorUserId: actor.userId,
      actorSessionId: actor.sessionId,
      purpose: dto.purpose,
      expiresAt,
    });
    await this.repository.appendAudit({
      documentId: row.id,
      versionId: row.currentVersion.id,
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      action: 'documents.access_grant.create',
      outcome: 'SUCCESS',
      reason: dto.purpose,
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });
    return {
      data: { token, purpose: dto.purpose, expiresAt: expiresAt.toISOString() },
    };
  }

  async download(
    id: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
    expectedSource?: {
      sourceModule: string;
      sourceEntityType: string;
      sourceEntityId: string;
    },
  ): Promise<DocumentFileDelivery> {
    const row = await this.findVisibleDetail(id, actor);
    if (!row || !row.currentVersion)
      throw new NotFoundException('سند پیدا نشد.');
    if (
      expectedSource &&
      (row.sourceModule !== expectedSource.sourceModule ||
        row.sourceEntityType !== expectedSource.sourceEntityType ||
        row.sourceEntityId !== expectedSource.sourceEntityId)
    )
      throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);
    const sensitive =
      row.confidentiality === 'CONFIDENTIAL' ||
      row.confidentiality === 'RESTRICTED' ||
      (isWorkbenchFeedbackAttachment(row) && row.ownerUserId !== actor.userId);
    const scanAllowed = fileDeliveryScanAllowed(row.currentVersion.scanStatus);
    const baseAllowed =
      actor.permissions.includes('documents.file.read') &&
      actor.permissions.includes('documents.download') &&
      (!sensitive ||
        (actor.permissions.includes('documents.sensitive.download') &&
          isOptionalOperationReason(metadata.sensitiveReason, 500))) &&
      row.archiveStatus === 'ACTIVE' &&
      scanAllowed;
    const confidentialAccessAllowed = await this.hasConfidentialAccess(
      row,
      actor,
      metadata,
    );
    const stepUpAllowed =
      baseAllowed && row.requiresStepUpVerification
        ? await this.consumeAccessGrant(row.id, actor, 'DOWNLOAD', metadata)
        : true;
    const allowed = baseAllowed && confidentialAccessAllowed && stepUpAllowed;
    await this.repository.appendAudit({
      documentId: row.id,
      versionId: row.currentVersion.id,
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      action: 'documents.download',
      outcome: allowed ? 'SUCCESS' : 'FAILURE',
      reason: allowed
        ? metadata.sensitiveReason?.trim() || null
        : baseAllowed && !confidentialAccessAllowed
          ? 'CONFIDENTIAL_CODE_REQUIRED'
          : baseAllowed && row.requiresStepUpVerification
            ? 'DOWNLOAD_STEP_UP_DENIED'
            : 'DOWNLOAD_POLICY_DENIED',
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });
    if (!allowed) {
      if (!scanAllowed)
        throw new ConflictException(
          'فایل تا پایان اسکن امنیتی قابل دریافت نیست.',
        );
      throw new ForbiddenException('دانلود این سند مجاز نیست.');
    }
    return {
      stream: await this.storage.openQuarantined(
        row.currentVersion.storageObjectKey,
        Number(row.currentVersion.sizeBytes),
      ),
      fileName: canRevealDocumentMetadata(row, actor, confidentialAccessAllowed)
        ? row.currentVersion.safeDownloadName
        : `protected-file.${row.currentVersion.extension}`,
      mimeType: row.currentVersion.detectedMimeType,
      sizeBytes: Number(row.currentVersion.sizeBytes),
    };
  }

  /** Public module boundary for active, non-sensitive XLSX manifest templates. */
  async readManifestTemplateReference(
    id: string,
    actor: AuthenticatedActor,
  ): Promise<DocumentFileDelivery> {
    const row = await this.findVisibleDetail(id, actor);
    if (!row || !row.currentVersion)
      throw new NotFoundException('فایل قالب MANIFEST پیدا نشد.');
    const allowed =
      row.documentType.code === 'MANIFEST' &&
      row.archiveStatus === 'ACTIVE' &&
      row.confidentiality !== 'CONFIDENTIAL' &&
      row.confidentiality !== 'RESTRICTED' &&
      row.currentVersion.scanStatus === 'CLEAN' &&
      row.currentVersion.detectedMimeType ===
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    await this.repository.appendAudit({
      documentId: row.id,
      versionId: row.currentVersion.id,
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      action: 'documents.manifest_template.read',
      outcome: allowed ? 'SUCCESS' : 'FAILURE',
      reason: allowed
        ? 'RESERVATION_MANIFEST_EXPORT'
        : 'TEMPLATE_POLICY_DENIED',
      ipSummary: '',
      userAgentSummary: '',
    });
    if (!allowed)
      throw new ConflictException(
        'فایل قالب MANIFEST باید فعال، غیرمحرمانه، XLSX و اسکن‌شده باشد.',
      );
    return {
      stream: await this.storage.openQuarantined(
        row.currentVersion.storageObjectKey,
        Number(row.currentVersion.sizeBytes),
      ),
      fileName: row.currentVersion.safeDownloadName,
      mimeType: row.currentVersion.detectedMimeType,
      sizeBytes: Number(row.currentVersion.sizeBytes),
    };
  }

  async preview(
    id: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<DocumentFileDelivery> {
    return this.previewFile(id, actor, metadata);
  }

  private async previewFile(
    id: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
    authorizedLogo?: DocumentDetailRow,
    referenceReason = 'MASTER_DATA_LOGO_ANTIVIRUS_EXEMPT',
  ): Promise<DocumentFileDelivery> {
    const row = authorizedLogo ?? (await this.findVisibleDetail(id, actor));
    if (!row || !row.currentVersion)
      throw new NotFoundException('سند پیدا نشد.');
    this.assertDomain(row.documentType.domain, actor.permissions);

    const sensitive =
      row.confidentiality === 'CONFIDENTIAL' ||
      row.confidentiality === 'RESTRICTED' ||
      (isWorkbenchFeedbackAttachment(row) && row.ownerUserId !== actor.userId);
    const sensitiveAllowed =
      !sensitive ||
      (actor.permissions.includes('documents.sensitive.read') &&
        isOptionalOperationReason(metadata.sensitiveReason, 500));
    const previewable =
      previewableImageMimeTypes.has(row.currentVersion.detectedMimeType) ||
      row.currentVersion.detectedMimeType === 'application/pdf';
    const scanAllowed = fileDeliveryScanAllowed(row.currentVersion.scanStatus);
    const baseAllowed =
      actor.permissions.includes('documents.file.read') &&
      sensitiveAllowed &&
      row.archiveStatus === 'ACTIVE' &&
      scanAllowed &&
      previewable;
    const confidentialAccessAllowed = await this.hasConfidentialAccess(
      row,
      actor,
      metadata,
    );
    const stepUpAllowed =
      baseAllowed && row.requiresStepUpVerification
        ? await this.consumeAccessGrant(row.id, actor, 'PREVIEW', metadata)
        : true;
    const allowed = baseAllowed && confidentialAccessAllowed && stepUpAllowed;

    const denialReason = !scanAllowed
      ? 'PREVIEW_SCAN_BLOCKED'
      : !previewable
        ? 'PREVIEW_TYPE_UNSUPPORTED'
        : baseAllowed && !confidentialAccessAllowed
          ? 'CONFIDENTIAL_CODE_REQUIRED'
          : baseAllowed && row.requiresStepUpVerification
            ? 'PREVIEW_STEP_UP_DENIED'
            : 'PREVIEW_POLICY_DENIED';
    await this.repository.appendAudit({
      documentId: row.id,
      versionId: row.currentVersion.id,
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      action: 'documents.file.preview',
      outcome: allowed ? 'SUCCESS' : 'FAILURE',
      reason: allowed
        ? authorizedLogo
          ? referenceReason
          : metadata.sensitiveReason?.trim() || null
        : denialReason,
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });

    if (!scanAllowed) {
      throw new ConflictException('مشاهده محتوای این سند مجاز نیست.');
    }
    if (!previewable) {
      throw new UnsupportedMediaTypeException(
        'مشاهده محتوای این سند مجاز نیست.',
      );
    }
    if (!allowed) {
      throw new ForbiddenException('مشاهده محتوای این سند مجاز نیست.');
    }

    return {
      stream: await this.storage.openQuarantined(
        row.currentVersion.storageObjectKey,
        Number(row.currentVersion.sizeBytes),
      ),
      fileName: canRevealDocumentMetadata(row, actor, confidentialAccessAllowed)
        ? row.currentVersion.safeDownloadName
        : `protected-file.${row.currentVersion.extension}`,
      mimeType: row.currentVersion.detectedMimeType,
      sizeBytes: Number(row.currentVersion.sizeBytes),
    };
  }

  private async consumeAccessGrant(
    documentId: string,
    actor: AuthenticatedActor,
    purpose: DocumentAccessPurposeCode,
    metadata: DocumentRequestMetadata,
  ): Promise<boolean> {
    if (!metadata.accessGrantToken) return false;
    return this.repository.consumeAccessGrant({
      tokenHash: createHash('sha256')
        .update(metadata.accessGrantToken, 'utf8')
        .digest('hex'),
      documentId,
      actorUserId: actor.userId,
      actorSessionId: actor.sessionId,
      purpose,
    });
  }

  private async hasConfidentialAccess(
    row: DocumentDetailRow,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<boolean> {
    if (!row.confidentialAccessCodeHash) return true;
    if (!metadata.confidentialAccessGrantToken) return false;
    return this.repository.hasConfidentialAccessGrant({
      tokenHash: createHash('sha256')
        .update(metadata.confidentialAccessGrantToken, 'utf8')
        .digest('hex'),
      documentId: row.id,
      actorUserId: actor.userId,
      actorSessionId: actor.sessionId,
    });
  }

  private async assertConfidentialAccess(
    row: DocumentDetailRow,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ): Promise<void> {
    if (await this.hasConfidentialAccess(row, actor, metadata)) return;
    await this.auditAccessGrantFailure(
      row,
      actor,
      metadata,
      'CONFIDENTIAL_CODE_REQUIRED',
    );
    throw new ForbiddenException({
      code: 'DOCUMENT_CONFIDENTIAL_CODE_REQUIRED',
      message: 'برای انجام این عملیات، کد محرمانگی را وارد کنید.',
    });
  }

  private auditAccessGrantFailure(
    row: DocumentDetailRow,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
    reason: string,
  ) {
    return this.repository.appendAudit({
      documentId: row.id,
      ...(row.currentVersion ? { versionId: row.currentVersion.id } : {}),
      actorUserId: actor.userId,
      actorBranchId: row.branchId,
      action: 'documents.access_grant.create',
      outcome: 'FAILURE',
      reason,
      ipSummary: summarizeIp(metadata.ipAddress),
      userAgentSummary: summarizeUserAgent(metadata.userAgent),
    });
  }
}
