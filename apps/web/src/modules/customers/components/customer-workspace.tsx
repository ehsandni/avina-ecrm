'use client';
import {
  downloadStarted,
  downloadFailed,
  downloadLocalFile,
} from '@/components/ui/file-feedback';
import { showActionFailure, showActionResult } from '@/components/ui/toast';
import { uiConfirm } from '@/i18n/dialogs';

import { CustomerBasicFields } from './customer-basic-fields';
import { useOverviewIdentity } from './use-overview-identity';
import { CustomerDossierPanel } from './customer-dossier-panel';

import type {
  BranchReference,
  CustomerActivityEntry,
  CustomerAuditEntry,
  CustomerDetail,
  CustomerAddressType,
  CustomerConsentChannel,
  CustomerContactType,
  CustomerListMetrics,
  CustomerListQuery,
  CustomerMutationRequest,
  CustomerRelationshipType,
  CustomerRole,
  CustomerSummary,
  CustomerStatusHistoryEntry,
  DocumentOptionsResponseV1,
  DuplicateCandidate,
  MasterDataRecord,
} from '@nora/contracts';
import {
  AlertTriangle,
  Ban,
  CircleCheck,
  Download,
  Eye,
  FilePenLine,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Upload,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';

import { Button, buttonVariants } from '@/components/ui/button';
import { PhoneFilterToggle } from '@/components/ui/phone-menu-toggle';
import {
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/form-controls';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/overlays';
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  FilterBar,
  PageHeader,
  Skeleton,
} from '@/components/ui/surfaces';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import {
  masterDataApi,
  MasterDataApiError,
} from '@/modules/master-data/api/client';
import { customersApi, CustomersApiError } from '../api/client';
import { customerDocumentsApi } from '../api/customer-documents-client';
import {
  isMasterReferenceSelectable,
  loadCustomerMasterData,
} from '../api/customer-master-data';
import {
  contactDisplayValue,
  contactCallHref,
  customerDraft,
  isValidIranianNationalId,
  normalizeNationalId,
} from '../model/customer';
import { formatCustomerDate } from '../model/customer-calendar';
import { validateCustomerEntryRows } from '../model/customer-entry';
import { customerBranchOptions } from '../model/customer-branches';
import {
  customerImportHeaders,
  CUSTOMER_IMPORT_TEMPLATE_VERSION,
  downloadCustomerXlsx,
  parseCustomerXlsx,
} from '../model/customer-xlsx';
import {
  previewCustomerImport,
  type CustomerImportPreviewRow,
} from '../model/customer-import-preview';
import {
  CustomerDateField,
  type CustomerCalendarMode,
} from './customer-date-field';
import { CustomerDocumentsPanel } from './customer-documents-panel';
import {
  CustomerEntrySheet,
  type CustomerEntryRow,
} from './customer-entry-sheet';
import {
  buildCustomerConsentRequest,
  customerListFailureState,
  customerSensitiveRevealFeedback,
  fetchCustomerConflictSnapshot,
} from './customer-workspace-state';
import { isUncertainCustomerCreateFailure } from './customer-create-failure';

const pageSize = 20;
const exportPageSize = 100;
const emptyMetrics: CustomerListMetrics = {
  totalCustomers: 0,
  totalPassengers: 0,
  newCustomersLastThreeMonths: 0,
  returningCustomerRate: null,
  returningCustomerRateStatus: 'awaiting-sales-public-contract',
};

type RequestState =
  'loading' | 'ready' | 'error' | 'unauthorized' | 'forbidden';
type FormMode = 'create' | 'view' | 'edit';
export type CustomerTab =
  | 'overview'
  | 'dossier'
  | 'contacts'
  | 'addresses'
  | 'consents'
  | 'companions'
  | 'status-history'
  | 'duplicates'
  | 'activity'
  | 'audit';

const customerTabs: readonly CustomerTab[] = [
  'overview',
  'dossier',
  'contacts',
  'addresses',
  'consents',
  'companions',
  'status-history',
  'duplicates',
  'activity',
  'audit',
];

function customerRoleLabel(roles: readonly CustomerRole[]) {
  const customer = roles.includes('customer');
  const passenger = roles.includes('passenger');
  if (customer && passenger) return 'مشتری و مسافر';
  return passenger ? 'مسافر' : 'مشتری';
}

const CUSTOMER_SUPPORT_REQUEST_REASON = 'support-request';

async function listMasterData(
  resource: 'organizations' | 'acquaintance-methods' | 'countries' | 'cities',
  retriedAfterRefresh = false,
) {
  try {
    return await masterDataApi.list(
      resource,
      {
        search: '',
        status: 'active',
        sortBy: 'name',
        sortDirection: 'asc',
        page: 1,
        pageSize: 100,
      },
      'customers',
    );
  } catch (error) {
    const apiBaseUrl = getPublicApiBaseUrl();
    if (
      error instanceof MasterDataApiError &&
      error.status === 401 &&
      !retriedAfterRefresh &&
      apiBaseUrl &&
      (await refreshAuthenticatedSession(apiBaseUrl))
    )
      return listMasterData(resource, true);
    throw error;
  }
}

function safeCustomerId(value: string | null) {
  return value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
    ? value
    : null;
}

interface NewCompanionDraft {
  key: number;
  source: 'new' | 'primaryCustomer';
  firstName: string;
  lastName: string;
  nationalId: string;
  birthDate: string;
  passportNumber: string;
  phone: string;
  email: string;
  organizationId: string;
  relationshipType: CustomerRelationshipType;
  documents: NewPassengerDocumentDraft[];
}

interface NewPassengerDocumentDraft {
  key: number;
  file: File | null;
  title: string;
  documentTypeId: string;
  categoryId: string;
  confidentiality: string;
  validUntil: string;
}

type PassengerDocumentOptions = DocumentOptionsResponseV1['data'];

let companionDraftKey = 0;
let passengerDocumentDraftKey = 0;

function emptyCompanionDraft(): NewCompanionDraft {
  companionDraftKey += 1;
  return {
    key: companionDraftKey,
    source: 'new',
    firstName: '',
    lastName: '',
    nationalId: '',
    birthDate: '',
    passportNumber: '',
    phone: '',
    email: '',
    organizationId: '',
    relationshipType: 'companion',
    documents: [],
  };
}

export function CustomerDrawer({
  mode,
  customer: initialCustomer,
  fixedKind,
  createBranchId,
  activeTab,
  onTabChange,
  onClose,
  onSaved,
  onPartiallyCreated,
  returnFocusRef,
  calendarMode,
  onCalendarModeChange,
}: {
  mode: FormMode;
  customer?: CustomerDetail | undefined;
  fixedKind?: CustomerMutationRequest['kind'];
  createBranchId?: string;
  activeTab: CustomerTab;
  onTabChange: (tab: CustomerTab) => void;
  onClose: () => void;
  onSaved: (message: string, detail: CustomerDetail) => Promise<void>;
  onPartiallyCreated?: (detail: CustomerDetail) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  calendarMode: CustomerCalendarMode;
  onCalendarModeChange: (mode: CustomerCalendarMode) => void;
}) {
  const [draft, setDraft] = useState<CustomerMutationRequest>(() => ({
    ...customerDraft(initialCustomer),
    ...(fixedKind ? { kind: fixedKind } : {}),
  }));
  const [customer, setCustomer] = useState<CustomerDetail | undefined>(
    initialCustomer,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [partialCustomer, setPartialCustomer] = useState<CustomerDetail | null>(
    null,
  );
  const [creationOutcomeUncertain, setCreationOutcomeUncertain] =
    useState(false);
  const createSubmitting = useRef(false);
  const [conflictRefreshPending, setConflictRefreshPending] = useState(false);
  const [masters, setMasters] = useState<{
    organizations: readonly MasterDataRecord[];
    acquaintanceMethods: readonly MasterDataRecord[];
    countries: readonly MasterDataRecord[];
    cities: readonly MasterDataRecord[];
  }>({
    organizations: [],
    acquaintanceMethods: [],
    countries: [],
    cities: [],
  });
  const [masterWarning, setMasterWarning] = useState<string | null>(null);
  const [contactType, setContactType] = useState<CustomerContactType>('phone');
  const [contactLabel, setContactLabel] = useState('اصلی');
  const [contact, setContact] = useState('');
  const [primaryPhone, setPrimaryPhone] = useState('');
  const [primaryEmail, setPrimaryEmail] = useState('');
  const [newCompanions, setNewCompanions] = useState<NewCompanionDraft[]>([]);
  const [expandedCompanionKey, setExpandedCompanionKey] = useState<
    number | null
  >(null);
  const [passengerDocumentOptions, setPassengerDocumentOptions] =
    useState<PassengerDocumentOptions | null>(null);
  const [passengerDocumentOptionsLoading, setPassengerDocumentOptionsLoading] =
    useState(false);
  const [sensitiveFeedback, setSensitiveFeedback] = useState<{
    kind: 'success' | 'unauthorized' | 'forbidden' | 'unreadable' | 'error';
    message: string;
  } | null>(null);
  const [revealedDetail, setRevealedDetail] = useState<CustomerDetail | null>(
    null,
  );
  const sensitiveRequestId = useRef(0);
  const [addressType, setAddressType] = useState<CustomerAddressType>('home');
  const [address, setAddress] = useState('');
  const customerOnlyEntry =
    mode === 'create' &&
    draft.kind === 'person' &&
    draft.roles.includes('customer') &&
    !draft.roles.includes('passenger');
  const [countryId, setCountryId] = useState('');
  const [cityId, setCityId] = useState('');
  const [companionSearch, setCompanionSearch] = useState('');
  const [companionOptions, setCompanionOptions] = useState<
    readonly CustomerSummary[]
  >([]);
  const [companionId, setCompanionId] = useState('');
  const [relationshipType, setRelationshipType] =
    useState<CustomerRelationshipType>('companion');
  const [consentChannel, setConsentChannel] =
    useState<CustomerConsentChannel>('all');
  const [consentSource, setConsentSource] = useState('staff-ui');
  const [consentReason, setConsentReason] = useState('');
  const [duplicates, setDuplicates] = useState<readonly DuplicateCandidate[]>(
    [],
  );
  const [statusHistory, setStatusHistory] = useState<
    readonly CustomerStatusHistoryEntry[]
  >([]);
  const [activities, setActivities] = useState<
    readonly CustomerActivityEntry[]
  >([]);
  const [auditEvents, setAuditEvents] = useState<readonly CustomerAuditEntry[]>(
    [],
  );
  const [historyState, setHistoryState] = useState<RequestState>('loading');
  const [activityState, setActivityState] = useState<RequestState>('loading');
  const [auditState, setAuditState] = useState<RequestState>('loading');
  const readonly = mode === 'view';
  const displayedCustomer = revealedDetail ?? customer;
  const overviewIdentity = useOverviewIdentity(
    customer,
    activeTab === 'overview',
  );
  const nationalIdDisplay =
    overviewIdentity?.nationalId ?? customer?.maskedNationalId;
  const passportDisplay =
    overviewIdentity?.passportNumber ?? customer?.maskedPassportNumber;

  const requestTimelines = useCallback(() => {
    if (!customer) return;
    void customersApi
      .statusHistory(customer.id)
      .then((response) => {
        setStatusHistory(response.data);
        setHistoryState('ready');
      })
      .catch((error: unknown) =>
        setHistoryState(customerListFailureState(error)),
      );
    void customersApi
      .activity(customer.id)
      .then((response) => {
        setActivities(response.data);
        setActivityState('ready');
      })
      .catch((error: unknown) =>
        setActivityState(customerListFailureState(error)),
      );
    void customersApi
      .audit(customer.id)
      .then((response) => {
        setAuditEvents(response.data);
        setAuditState('ready');
      })
      .catch((error: unknown) =>
        setAuditState(customerListFailureState(error)),
      );
  }, [customer]);

  useEffect(() => {
    requestTimelines();
  }, [requestTimelines]);

  const loadTimelines = useCallback(() => {
    setHistoryState('loading');
    setActivityState('loading');
    setAuditState('loading');
    requestTimelines();
  }, [requestTimelines]);

  useEffect(() => {
    const remask = () => {
      sensitiveRequestId.current += 1;
      setRevealedDetail(null);
      setSensitiveFeedback(null);
    };
    const timer = revealedDetail
      ? window.setTimeout(remask, 60_000)
      : undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') remask();
    };
    window.addEventListener('blur', remask);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      sensitiveRequestId.current += 1;
      window.clearTimeout(timer);
      window.removeEventListener('blur', remask);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [revealedDetail]);

  async function refreshAfterConflict(customerId: string) {
    const result = await fetchCustomerConflictSnapshot(
      customerId,
      draft,
      async (id) => (await customersApi.detail(id)).data,
    );
    setMessage(result.message);
    if (result.status === 'refreshed') {
      setCustomer(result.customer);
      setRevealedDetail(null);
      setConflictRefreshPending(false);
      return;
    }
    setConflictRefreshPending(true);
  }

  useEffect(() => {
    let active = true;
    void loadCustomerMasterData(initialCustomer)
      .then((loaded) => {
        if (!active) return;
        setMasters(loaded);
      })
      .catch(() => {
        if (active) {
          setMasterWarning(
            'اطلاعات پایه در دسترس نیست؛ انتخاب مرجع جدید موقتاً غیرفعال است.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [initialCustomer]);

  useEffect(() => {
    if (!companionSearch.trim() || !customer) return;
    const timer = window.setTimeout(() => {
      void customersApi
        .list({
          search: companionSearch,
          kind: 'person',
          status: 'active',
          role: 'all',
          branchId: 'all',
          acquaintanceMethodId: 'all',
          createdFrom: null,
          createdTo: null,
          updatedFrom: null,
          updatedTo: null,
          sortBy: 'displayName',
          sortDirection: 'asc',
          page: 1,
          pageSize: 25,
        })
        .then((response) =>
          setCompanionOptions(
            response.data.filter((record) => record.id !== customer.id),
          ),
        )
        .catch(() => setCompanionOptions([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [companionSearch, customer]);

  async function perform(
    operation: () => Promise<{ data: CustomerDetail }>,
    success: string,
  ) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await operation();
      setRevealedDetail(null);
      await onSaved(success, response.data);
    } catch (error) {
      if (
        error instanceof CustomersApiError &&
        error.status === 409 &&
        customer
      ) {
        await refreshAfterConflict(customer.id);
      } else {
        setMessage(
          error instanceof Error ? error.message : 'عملیات ناموفق بود.',
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function loadPassengerDocumentOptions() {
    if (passengerDocumentOptions) return passengerDocumentOptions;
    setPassengerDocumentOptionsLoading(true);
    try {
      const response = await customerDocumentsApi.options();
      setPassengerDocumentOptions(response.data);
      return response.data;
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'دریافت گزینه‌های مدارک مسافر ناموفق بود.',
      );
      return null;
    } finally {
      setPassengerDocumentOptionsLoading(false);
    }
  }

  async function addPassengerDocument(companionIndex: number) {
    const options = await loadPassengerDocumentOptions();
    if (!options) return;
    const identityTypes = options.documentTypes.filter(
      (documentType) => documentType.domain === 'CUSTOMER_IDENTITY',
    );
    const firstType =
      identityTypes.find((documentType) => documentType.code === 'PASSPORT') ??
      identityTypes[0];
    const firstCategory =
      options.categories.find(
        (category) => category.code === 'CUSTOMER_IDENTITY',
      ) ?? options.categories[0];
    if (!firstType || !firstCategory) {
      setMessage('نوع یا دسته‌بندی مناسب برای مدارک مسافر تعریف نشده است.');
      return;
    }
    passengerDocumentDraftKey += 1;
    const document: NewPassengerDocumentDraft = {
      key: passengerDocumentDraftKey,
      file: null,
      title: firstType.name,
      documentTypeId: firstType.id,
      categoryId: firstCategory.id,
      confidentiality: firstType.defaultConfidentiality,
      validUntil: '',
    };
    setNewCompanions((current) =>
      current.map((companion, index) =>
        index === companionIndex
          ? { ...companion, documents: [...companion.documents, document] }
          : companion,
      ),
    );
  }

  function updatePassengerDocument(
    companionIndex: number,
    documentKey: number,
    patch: Partial<Omit<NewPassengerDocumentDraft, 'key'>>,
  ) {
    setNewCompanions((current) =>
      current.map((companion, index) =>
        index === companionIndex
          ? {
              ...companion,
              documents: companion.documents.map((document) =>
                document.key === documentKey
                  ? { ...document, ...patch }
                  : document,
              ),
            }
          : companion,
      ),
    );
  }

  function removePassengerDocument(
    companionIndex: number,
    documentKey: number,
  ) {
    setNewCompanions((current) =>
      current.map((companion, index) =>
        index === companionIndex
          ? {
              ...companion,
              documents: companion.documents.filter(
                (document) => document.key !== documentKey,
              ),
            }
          : companion,
      ),
    );
  }

  async function uploadPassengerDocuments(
    passenger: CustomerDetail,
    documents: readonly NewPassengerDocumentDraft[],
  ) {
    for (const document of documents) {
      if (!document.file) continue;
      const form = new FormData();
      form.set('file', document.file);
      form.set('title', document.title.trim());
      form.set('documentTypeId', document.documentTypeId);
      form.set('categoryId', document.categoryId);
      form.set('branchId', passenger.ownerBranchId);
      form.set('ownerUserId', passengerDocumentOptions!.currentUserId);
      form.set('sourceModule', 'customers');
      form.set('sourceEntityType', 'Customer');
      form.set('sourceEntityId', passenger.id);
      form.set('sourceDisplayLabel', `پرونده مسافر ${passenger.displayName}`);
      form.set('confidentiality', document.confidentiality);
      form.set('versionNote', 'ثبت هم‌زمان با ایجاد پرونده مسافر');
      if (document.validUntil) form.set('validUntil', document.validUntil);
      await customerDocumentsApi.upload(form);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedCompanions = customerOnlyEntry ? [] : newCompanions;
    if (
      customerOnlyEntry &&
      (!primaryPhone.trim() || address.trim().length < 2)
    ) {
      setMessage('شماره تماس و نشانی مشتری را تکمیل کنید.');
      return;
    }
    if (busy || partialCustomer || creationOutcomeUncertain) return;
    if (mode === 'create' && draft.kind === 'person') {
      const entryError = validateCustomerEntryRows([
        {
          label: 'مشتری اصلی',
          firstName: draft.firstName ?? '',
          lastName: draft.lastName ?? '',
          nationalId: draft.nationalId ?? '',
        },
        ...submittedCompanions.flatMap((row, index) =>
          row.source === 'new'
            ? [
                {
                  label: `مسافر ${index + 1}`,
                  firstName: row.firstName,
                  lastName: row.lastName,
                  nationalId: row.nationalId,
                },
              ]
            : [],
        ),
      ]);
      if (entryError) {
        setMessage(entryError);
        return;
      }
    }
    if (
      mode === 'create' &&
      draft.kind === 'person' &&
      !customerOnlyEntry &&
      !isValidIranianNationalId(draft.nationalId ?? '')
    ) {
      setMessage('کد ملی مشتری باید ده‌رقمی و دارای رقم کنترل معتبر باشد.');
      return;
    }
    const invalidPassengerIndex = submittedCompanions.findIndex(
      (companion) =>
        companion.source === 'new' &&
        !isValidIranianNationalId(companion.nationalId),
    );
    if (invalidPassengerIndex >= 0) {
      setMessage(
        `کد ملی مسافر شماره ${(invalidPassengerIndex + 1).toLocaleString('fa-IR')} معتبر نیست.`,
      );
      return;
    }
    if (
      mode === 'create' &&
      draft.roles.includes('passenger') &&
      !draft.birthDate
    ) {
      setMessage('تاریخ تولد مسافر الزامی است.');
      return;
    }
    if (
      !customerOnlyEntry &&
      draft.passportNumber?.trim() &&
      !/^[A-Z0-9-]{4,24}$/.test(
        draft.passportNumber.trim().toUpperCase().replace(/\s+/g, ''),
      )
    ) {
      setMessage('شماره پاسپورت معتبر نیست.');
      return;
    }
    const missingBirthDateIndex = submittedCompanions.findIndex((companion) =>
      companion.source === 'primaryCustomer'
        ? !draft.birthDate
        : !companion.birthDate,
    );
    if (missingBirthDateIndex >= 0) {
      setMessage(
        `تاریخ تولد مسافر شماره ${(missingBirthDateIndex + 1).toLocaleString('fa-IR')} الزامی است.`,
      );
      return;
    }
    const invalidPassportIndex = submittedCompanions.findIndex(
      (companion) =>
        companion.source === 'new' &&
        companion.passportNumber.trim() &&
        !/^[A-Z0-9-]{4,24}$/.test(
          companion.passportNumber.trim().toUpperCase().replace(/\s+/g, ''),
        ),
    );
    if (invalidPassportIndex >= 0) {
      setMessage(
        `شماره پاسپورت مسافر شماره ${(invalidPassportIndex + 1).toLocaleString('fa-IR')} معتبر نیست.`,
      );
      return;
    }
    for (const [companionIndex, companion] of submittedCompanions.entries()) {
      for (const document of companion.documents) {
        const documentType = passengerDocumentOptions?.documentTypes.find(
          (item) => item.id === document.documentTypeId,
        );
        const passengerNumber = (companionIndex + 1).toLocaleString('fa-IR');
        if (!document.file) continue;
        if (document.title.trim().length < 2) {
          setMessage(`عنوان مدرک مسافر شماره ${passengerNumber} معتبر نیست.`);
          return;
        }
        if (!documentType || !document.categoryId) {
          setMessage(
            `نوع یا دسته‌بندی مدرک مسافر شماره ${passengerNumber} معتبر نیست.`,
          );
          return;
        }
        if (documentType.requiresExpiry && !document.validUntil) {
          setMessage(
            `تاریخ انقضای مدرک مسافر شماره ${passengerNumber} الزامی است.`,
          );
          return;
        }
        if (document.file.size > documentType.maxFileSizeBytes) {
          setMessage(
            `حجم مدرک مسافر شماره ${passengerNumber} بیش از حد مجاز است.`,
          );
          return;
        }
        if (!documentType.allowedMimeTypes.includes(document.file.type)) {
          setMessage(`نوع فایل مدرک مسافر شماره ${passengerNumber} مجاز نیست.`);
          return;
        }
      }
    }
    const primaryCustomerIsPassenger =
      mode === 'create' &&
      !customerOnlyEntry &&
      newCompanions[0]?.source === 'primaryCustomer';
    const primaryPassenger = submittedCompanions.find(
      (companion) => companion.source === 'primaryCustomer',
    );
    const submittedDraft: CustomerMutationRequest = customerOnlyEntry
      ? {
          kind: 'person',
          firstName: draft.firstName ?? '',
          lastName: draft.lastName ?? '',
          displayName: [draft.firstName?.trim(), draft.lastName?.trim()]
            .filter(Boolean)
            .join(' '),
          roles: ['customer'],
        }
      : {
          ...draft,
          ...(draft.nationalId
            ? { nationalId: normalizeNationalId(draft.nationalId) }
            : {}),
          displayName:
            draft.kind === 'person'
              ? `${draft.firstName?.trim() ?? ''} ${draft.lastName?.trim() ?? ''}`.trim()
              : draft.displayName,
          roles: primaryCustomerIsPassenger
            ? Array.from(new Set([...draft.roles, 'passenger' as const]))
            : draft.roles,
        };
    if (!draft.nationalId?.trim()) delete submittedDraft.nationalId;
    if (!submittedDraft.passportNumber?.trim())
      delete submittedDraft.passportNumber;
    if (!submittedDraft.roles.length) {
      setMessage('حداقل یک نقش مشتری یا مسافر انتخاب کنید.');
      return;
    }
    if (draft.kind === 'organization' && !draft.organizationId) {
      setMessage('سازمان مرجع را از اطلاعات پایه انتخاب کنید.');
      return;
    }
    if (customer) {
      await perform(
        () =>
          customersApi.update(customer.id, {
            ...submittedDraft,
            version: customer.version,
          }),
        'مشتری با موفقیت ویرایش شد.',
      );
    } else {
      if (createSubmitting.current) return;
      createSubmitting.current = true;
      setBusy(true);
      setMessage(null);
      let createdCustomer: CustomerDetail | null = null;
      let createAttempted = false;
      let pending =
        'پرونده ایجاد شد. اطلاعات تماس را در همان پرونده بررسی کنید.';
      try {
        createAttempted = true;
        createdCustomer = (
          await customersApi.create(submittedDraft, createBranchId, 'defer')
        ).data;
        if (primaryPhone.trim()) {
          createdCustomer = (
            await customersApi.addContact(
              createdCustomer.id,
              {
                type: 'phone',
                value: primaryPhone.trim(),
                label: 'اصلی',
                isPrimary: true,
                version: createdCustomer.version,
              },
              'defer',
            )
          ).data;
        }
        if (!customerOnlyEntry && primaryEmail.trim()) {
          createdCustomer = (
            await customersApi.addContact(
              createdCustomer.id,
              {
                type: 'email',
                value: primaryEmail.trim().toLowerCase(),
                label: 'اصلی',
                isPrimary: !primaryPhone.trim(),
                version: createdCustomer.version,
              },
              'defer',
            )
          ).data;
        }

        if (customerOnlyEntry) {
          pending = 'پرونده ایجاد شد. نشانی را در همان پرونده بررسی کنید.';
          createdCustomer = (
            await customersApi.addAddress(
              createdCustomer.id,
              {
                type: 'home',
                label: address.trim(),
                cityId: null,
                isPrimary: true,
                version: createdCustomer.version,
              },
              'defer',
            )
          ).data;
        }

        if (primaryPassenger?.documents.length) {
          pending = 'پرونده ایجاد شد. ثبت همه مدارک مسافر تأیید نشد.';
          await uploadPassengerDocuments(
            createdCustomer,
            primaryPassenger.documents,
          );
        }

        for (const companion of submittedCompanions) {
          if (companion.source === 'primaryCustomer') continue;
          pending = 'پرونده ایجاد شد. ثبت همه همراهان تأیید نشد.';
          let createdCompanion = (
            await customersApi.create(
              {
                kind: 'person',
                firstName: companion.firstName.trim(),
                lastName: companion.lastName.trim(),
                displayName:
                  `${companion.firstName.trim()} ${companion.lastName.trim()}`.trim(),
                nationalId: normalizeNationalId(companion.nationalId),
                organizationId: companion.organizationId || null,
                birthDate: companion.birthDate || null,
                passportNumber: companion.passportNumber.trim()
                  ? companion.passportNumber
                      .trim()
                      .toUpperCase()
                      .replace(/\s+/g, '')
                  : null,
                roles: ['passenger'],
                acquaintanceMethodId: null,
              },
              createBranchId,
              'defer',
            )
          ).data;
          const passengerId = createdCompanion.id;
          if (companion.phone.trim()) {
            createdCompanion = (
              await customersApi.addContact(
                createdCompanion.id,
                {
                  type: 'phone',
                  value: companion.phone.trim(),
                  label: 'اصلی',
                  isPrimary: true,
                  version: createdCompanion.version,
                },
                'defer',
              )
            ).data;
          }
          if (companion.email.trim()) {
            await customersApi.addContact(
              createdCompanion.id,
              {
                type: 'email',
                value: companion.email.trim().toLowerCase(),
                label: 'اصلی',
                isPrimary: !companion.phone.trim(),
                version: createdCompanion.version,
              },
              'defer',
            );
          }
          if (companion.documents.length) {
            pending = 'پرونده ایجاد شد. مدارک و ارتباط همراه را بررسی کنید.';
            await uploadPassengerDocuments(
              createdCompanion,
              companion.documents,
            );
          }
          pending = 'پرونده ایجاد شد. اتصال همراه به پرونده را بررسی کنید.';
          createdCustomer = (
            await customersApi.addCompanion(
              createdCustomer.id,
              {
                relatedCustomerId: passengerId,
                relationshipType: companion.relationshipType,
                version: createdCustomer.version,
              },
              'defer',
            )
          ).data;
        }

        const addedCompanionCount = submittedCompanions.filter(
          (companion) => companion.source === 'new',
        ).length;
        pending = 'پرونده ذخیره شد. فهرست مشتریان را تازه کنید.';
        await onSaved(
          primaryCustomerIsPassenger && addedCompanionCount
            ? `مشتری به‌عنوان مسافر و ${addedCompanionCount.toLocaleString('fa-IR')} همراه ثبت شدند.`
            : primaryCustomerIsPassenger
              ? 'مشتری بدون ایجاد رکورد تکراری به‌عنوان مسافر ثبت شد.'
              : addedCompanionCount
                ? `مشتری و ${addedCompanionCount.toLocaleString('fa-IR')} مسافر همراه ثبت شدند.`
                : 'مشتری با موفقیت ایجاد شد.',
          createdCustomer,
        );
        showActionResult(
          'ثبت مشتری',
          addedCompanionCount
            ? 'پرونده مشتری و همراهان ثبت شد.'
            : 'پرونده مشتری ایجاد شد.',
        );
      } catch (error) {
        if (createdCustomer) {
          setPartialCustomer(createdCustomer);
        }
        const uncertain =
          createAttempted &&
          !createdCustomer &&
          isUncertainCustomerCreateFailure(error);
        if (uncertain) setCreationOutcomeUncertain(true);
        if (createdCustomer) showActionResult('ثبت مشتری', pending, 'warning');
        else if (uncertain)
          showActionResult(
            'ثبت مشتری',
            'نتیجه ثبت مشخص نیست. ابتدا فهرست مشتریان را بررسی کنید.',
            'warning',
          );
        else showActionFailure('ثبت مشتری', error);
        setMessage(
          `${error instanceof Error ? error.message : 'عملیات ناموفق بود.'} ${createdCustomer ? 'پروندهٔ اصلی ایجاد شده، اما تکمیل اطلاعات جانبی ناموفق بود. برای جلوگیری از ثبت تکراری، همین پرونده را انتخاب کنید یا فهرست مشتریان را بررسی کنید.' : uncertain ? 'نتیجهٔ ثبت پرونده مشخص نیست. برای جلوگیری از ثبت تکراری، فهرست مشتریان را بررسی کنید و سپس این فرم را ببندید.' : 'اطلاعات را اصلاح کنید و دوباره تلاش کنید.'}`,
        );
      } finally {
        createSubmitting.current = false;
        setBusy(false);
      }
    }
  }

  function resizeCompanions(count: number) {
    if (!Number.isSafeInteger(count) || count < 0) return;
    const safeCount = count;
    if (
      count < newCompanions.length &&
      !uiConfirm(
        'ردیف‌های حذف‌شده و اطلاعات ذخیره‌نشده آن‌ها پاک می‌شوند. ادامه می‌دهید؟',
      )
    )
      return;
    setNewCompanions((current) =>
      safeCount > current.length
        ? [
            ...current,
            ...Array.from(
              { length: safeCount - current.length },
              emptyCompanionDraft,
            ),
          ]
        : current.slice(0, safeCount),
    );
  }

  function removeCompanion(index: number) {
    if (!uiConfirm('این ردیف و مدارک ذخیره‌نشده آن حذف شوند؟')) return;
    setNewCompanions((current) =>
      current.filter((_, itemIndex) => itemIndex !== index),
    );
  }

  function changeCompanionSource(
    index: number,
    source: 'new' | 'primaryCustomer',
  ) {
    if (
      !uiConfirm(
        'با تغییر شخص این ردیف، اطلاعات و مدارک ذخیره‌نشده آن پاک می‌شوند. ادامه می‌دهید؟',
      )
    )
      return;
    setNewCompanions((current) =>
      current.map((row, itemIndex) =>
        itemIndex === index
          ? { ...emptyCompanionDraft(), key: row.key, source }
          : row,
      ),
    );
  }

  function updateCompanion(
    index: number,
    patch: Partial<Omit<NewCompanionDraft, 'key'>>,
  ) {
    setNewCompanions((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    );
  }

  function handleEnterNavigation(event: KeyboardEvent<HTMLFormElement>) {
    if (
      mode !== 'create' ||
      event.key !== 'Enter' ||
      !(event.target instanceof HTMLInputElement)
    )
      return;
    event.preventDefault();
    const inputs = Array.from(
      event.currentTarget.querySelectorAll<HTMLInputElement>(
        'input:not([disabled])',
      ),
    ).filter((input) => input.type !== 'hidden');
    const currentIndex = inputs.indexOf(event.target);
    const nextInput = inputs[currentIndex + 1];
    if (nextInput) nextInput.focus();
    // Submission is always explicit; Enter must not save the whole sheet.
  }

  async function addContact() {
    if (!customer || !contact.trim()) return;
    await perform(
      () =>
        customersApi.addContact(customer.id, {
          type: contactType,
          value: contact,
          label: contactLabel.trim() || null,
          isPrimary: customer.contacts.length === 0,
          version: customer.version,
        }),
      'تماس به‌صورت fingerprint و مقدار ماسک‌شده ذخیره شد.',
    );
  }

  async function revealSensitive() {
    if (!customer) return;
    setBusy(true);
    setSensitiveFeedback(null);
    const requestId = ++sensitiveRequestId.current;
    try {
      const response = await customersApi.detail(
        customer.id,
        CUSTOMER_SUPPORT_REQUEST_REASON,
      );
      if (requestId !== sensitiveRequestId.current) return;
      setRevealedDetail(response.data);
      const hasRevealedValue = response.data.contacts.some((item) =>
        Boolean(item.value),
      );
      const feedback = hasRevealedValue
        ? {
            kind: 'success' as const,
            message:
              'شماره کامل برای همین مشاهده نمایش داده شد و دلیل آن در Audit ثبت شد.',
          }
        : {
            kind: 'error' as const,
            message:
              'Backend پاسخ داد، اما شماره کاملی در این پرونده برنگرداند. ثبت تماس و تنظیمات رمزگشایی را بررسی کنید.',
          };
      setSensitiveFeedback(feedback);
      requestTimelines();
    } catch (error) {
      setRevealedDetail(null);
      const feedback = customerSensitiveRevealFeedback(error);
      setSensitiveFeedback(feedback);
    } finally {
      setBusy(false);
    }
  }

  async function addAddress() {
    if (!customer || !address.trim()) return;
    await perform(
      () =>
        customersApi.addAddress(customer.id, {
          type: addressType,
          label: address,
          cityId: cityId || null,
          isPrimary: customer.addresses.length === 0,
          version: customer.version,
        }),
      'برچسب نشانی ثبت شد.',
    );
  }

  async function addConsent(status: 'granted' | 'revoked') {
    if (!customer) return;
    const result = buildCustomerConsentRequest({
      status,
      channel: consentChannel,
      source: consentSource,
      reason: consentReason,
      version: customer.version,
    });
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    await perform(
      () => customersApi.addConsent(customer.id, result.request),
      'تاریخچه رضایت ثبت شد.',
    );
  }

  async function addCompanion() {
    if (!customer || !companionId.trim()) return;
    await perform(
      () =>
        customersApi.addCompanion(customer.id, {
          relatedCustomerId: companionId,
          relationshipType,
          version: customer.version,
        }),
      'رابطه همراه ثبت شد.',
    );
  }

  async function detectDuplicates() {
    if (!customer) return;
    setBusy(true);
    try {
      const response = await customersApi.detectDuplicates(customer.id);
      setDuplicates(response.data);
      setMessage(
        response.data.length
          ? 'موارد مشابه برای بررسی دستی یافت شد.'
          : 'مورد مشابهی یافت نشد.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'تشخیص موارد مشابه ناموفق بود.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function review(
    candidate: DuplicateCandidate,
    status: 'confirmed-distinct' | 'merge-proposed',
  ) {
    setBusy(true);
    try {
      await customersApi.reviewDuplicate(candidate.id, {
        status,
        reason:
          status === 'confirmed-distinct'
            ? 'بررسی دستی: دو شخص متمایز هستند'
            : 'پیشنهاد ادغام پس از بررسی دستی',
        version: candidate.version,
      });
      setMessage(
        status === 'merge-proposed'
          ? 'پیشنهاد ثبت شد؛ اجرای Merge تا تصمیم محصول/امنیت مسدود است.'
          : 'تمایز دو رکورد ثبت شد.',
      );
      const response = await customersApi.detectDuplicates(
        candidate.sourceCustomerId,
      );
      setDuplicates(response.data);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'ثبت نتیجه بررسی ناموفق بود.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog onOpenChange={(open) => !open && !busy && onClose()} open>
      <DialogContent
        className="start-auto left-1/2 max-h-[calc(100dvh-2rem)] max-w-[90rem] overflow-x-hidden overflow-y-auto p-4 sm:p-6"
        onCloseAutoFocus={(event) => {
          if (!returnFocusRef) return;
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (returnFocusRef) event.stopPropagation();
        }}
      >
        <DialogTitle>
          {fixedKind
            ? (mode === 'create' ? 'ایجاد' : 'ویرایش') +
              ' ' +
              (fixedKind === 'person' ? 'شخص' : 'شرکت')
            : mode === 'create'
              ? 'ایجاد مشتری'
              : mode === 'edit'
                ? `ویرایش پرونده ${customerRoleLabel(draft.roles)}`
                : `پرونده ۳۶۰ درجه ${customerRoleLabel(draft.roles)}`}
        </DialogTitle>
        <DialogDescription
          className={mode === 'create' ? undefined : 'sr-only'}
        >
          {mode === 'create'
            ? 'هر نفر یک ردیف؛ اطلاعات را در جدول وارد کنید و در پایان ثبت همه را بزنید. تلفن، ایمیل و پاسپورت اختیاری‌اند.'
            : `اطلاعات کامل این ${customerRoleLabel(draft.roles)} را مشاهده و مدیریت کنید.`}
        </DialogDescription>
        <div aria-live="polite" role="status">
          {message ? (
            <Alert
              className="mt-4"
              description={message}
              title="نتیجه عملیات"
            />
          ) : null}
          {partialCustomer && onPartiallyCreated ? (
            <Button
              className="mt-3"
              disabled={busy}
              onClick={() => onPartiallyCreated(partialCustomer)}
              type="button"
              variant="outline"
            >
              انتخاب پروندهٔ ایجادشده
            </Button>
          ) : null}
          {creationOutcomeUncertain ? (
            <a
              className="mt-3 inline-block text-sm text-primary underline"
              href="/customers"
              rel="noopener noreferrer"
              target="_blank"
            >
              بررسی فهرست مشتریان B2c
            </a>
          ) : null}
          {conflictRefreshPending && customer ? (
            <Button
              className="mt-3"
              disabled={busy}
              onClick={() => void refreshAfterConflict(customer.id)}
              size="sm"
              type="button"
              variant="outline"
            >
              تلاش دوباره برای دریافت نسخه جدید
            </Button>
          ) : null}
          {masterWarning ? (
            <Alert
              className="mt-4"
              description={masterWarning}
              title="اطلاعات پایه"
              tone="warning"
            />
          ) : null}
        </div>

        <form
          className="mt-5 space-y-4"
          onKeyDown={handleEnterNavigation}
          onSubmit={submit}
        >
          <fieldset
            disabled={
              busy || Boolean(partialCustomer) || creationOutcomeUncertain
            }
            className="space-y-4 min-w-0"
          >
            {mode === 'create' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>۱ · اطلاعات پرونده</Badge>
                  {!customerOnlyEntry && <Badge>۲ · مسافران همراه</Badge>}
                  <span className="text-xs text-muted-foreground">
                    با Tab بین خانه‌ها حرکت کنید؛ مدارک از جزئیات هر ردیف باز
                    می‌شوند.
                  </span>
                </div>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label="نوع پرونده">
                <Select
                  disabled={
                    !!fixedKind || mode !== 'create' || newCompanions.length > 0
                  }
                  value={draft.kind}
                  onValueChange={(value) =>
                    setDraft((current) => ({
                      ...current,
                      kind: value as CustomerMutationRequest['kind'],
                      organizationId: null,
                      nationalId: '',
                      passportNumber: '',
                      firstName: '',
                      lastName: '',
                      displayName: '',
                      birthDate: null,
                      roles: ['customer'],
                    }))
                  }
                >
                  <SelectTrigger aria-label="نوع پرونده">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="person">شخص حقیقی</SelectItem>
                    <SelectItem value="organization">سازمان</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              {draft.kind === 'person' && mode !== 'create' ? (
                <>
                  <FormField id="customer-first-name" label="نام" required>
                    <Input
                      disabled={readonly}
                      id="customer-first-name"
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          firstName: event.target.value,
                        }))
                      }
                      required
                      value={draft.firstName ?? ''}
                    />
                  </FormField>
                  <FormField
                    id="customer-last-name"
                    label="نام خانوادگی"
                    required
                  >
                    <Input
                      disabled={readonly}
                      id="customer-last-name"
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          lastName: event.target.value,
                        }))
                      }
                      required
                      value={draft.lastName ?? ''}
                    />
                  </FormField>
                  <FormField
                    description={
                      !readonly && nationalIdDisplay
                        ? `ثبت‌شده: ${nationalIdDisplay} — فقط برای تغییر دوباره وارد کنید`
                        : ''
                    }
                    id="customer-national-id"
                    label="کد ملی"
                    required={false}
                  >
                    <Input
                      autoComplete="off"
                      disabled={readonly}
                      dir="ltr"
                      id="customer-national-id"
                      inputMode="numeric"
                      maxLength={10}
                      minLength={10}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          nationalId: event.target.value,
                        }))
                      }
                      pattern="[0-9۰-۹٠-٩]{10}"
                      placeholder={nationalIdDisplay ?? '0123456789'}
                      required={false}
                      value={
                        readonly
                          ? (nationalIdDisplay ?? 'ثبت نشده')
                          : (draft.nationalId ?? '')
                      }
                    />
                  </FormField>
                  <CustomerDateField
                    disabled={readonly}
                    id="customer-birth-date"
                    label={
                      draft.roles.includes('passenger')
                        ? 'تاریخ تولد (اجباری)'
                        : 'تاریخ تولد'
                    }
                    mode={calendarMode}
                    onModeChange={onCalendarModeChange}
                    onChange={(value) =>
                      setDraft((current) => ({
                        ...current,
                        birthDate: value || null,
                      }))
                    }
                    value={draft.birthDate ?? ''}
                  />
                  <FormField
                    description={
                      !readonly && passportDisplay
                        ? `ثبت‌شده: ${passportDisplay} — فقط برای تغییر دوباره وارد کنید`
                        : 'اختیاری؛ با حروف لاتین و عدد'
                    }
                    id="customer-passport-number"
                    label="شماره پاسپورت"
                  >
                    <Input
                      autoComplete="off"
                      disabled={readonly}
                      dir="ltr"
                      id="customer-passport-number"
                      maxLength={24}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          passportNumber: event.target.value.toUpperCase(),
                        }))
                      }
                      pattern="[A-Za-z0-9-]{4,24}"
                      placeholder={passportDisplay ?? 'A12345678'}
                      value={
                        readonly
                          ? (passportDisplay ?? 'ثبت نشده')
                          : (draft.passportNumber ?? '')
                      }
                    />
                  </FormField>
                </>
              ) : draft.kind === 'organization' ? (
                <FormField label="سازمان مرجع" required>
                  <Select
                    disabled={readonly || masters.organizations.length === 0}
                    onValueChange={(value) =>
                      setDraft((current) => ({
                        ...current,
                        organizationId: value,
                        displayName:
                          masters.organizations.find(
                            (item) => item.id === value,
                          )?.name ?? current.displayName,
                      }))
                    }
                    value={draft.organizationId ?? ''}
                  >
                    <SelectTrigger aria-label="سازمان مرجع">
                      <SelectValue placeholder="انتخاب از اطلاعات پایه" />
                    </SelectTrigger>
                    <SelectContent>
                      {masters.organizations.map((record) => (
                        <SelectItem
                          disabled={
                            !isMasterReferenceSelectable(
                              record,
                              draft.organizationId,
                            )
                          }
                          key={record.id}
                          value={record.id}
                        >
                          {record.name}
                          {record.status === 'inactive' ? ' (غیرفعال)' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              ) : null}
              {draft.kind === 'person' && mode !== 'create' ? (
                <FormField id="customer-code" label="کد مشتری">
                  <Input
                    id="customer-code"
                    dir="ltr"
                    readOnly
                    value={customer?.customerCode ?? ''}
                    placeholder="تخصیص خودکار پس از ثبت"
                  />
                </FormField>
              ) : null}
              {!customerOnlyEntry && (
                <FormField label="نحوه آشنایی">
                  <Select
                    disabled={
                      readonly || masters.acquaintanceMethods.length === 0
                    }
                    onValueChange={(value) =>
                      setDraft((current) => ({
                        ...current,
                        acquaintanceMethodId:
                          value === 'not-selected' ? null : value,
                      }))
                    }
                    value={draft.acquaintanceMethodId ?? 'not-selected'}
                  >
                    <SelectTrigger aria-label="نحوه آشنایی">
                      <SelectValue placeholder="انتخاب از اطلاعات پایه" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="not-selected">ثبت نشده</SelectItem>
                      {masters.acquaintanceMethods.map((record) => (
                        <SelectItem
                          disabled={
                            !isMasterReferenceSelectable(
                              record,
                              draft.acquaintanceMethodId,
                            )
                          }
                          key={record.id}
                          value={record.id}
                        >
                          {record.name}
                          {record.status === 'inactive' ? ' (غیرفعال)' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              )}
              <FormField label="نقش">
                <div className="flex gap-2">
                  {(['customer', 'passenger'] as CustomerRole[]).map((role) => (
                    <Button
                      disabled={
                        readonly ||
                        (draft.kind === 'organization' && role === 'passenger')
                      }
                      aria-pressed={draft.roles.includes(role)}
                      key={role}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          roles: current.roles.includes(role)
                            ? current.roles.filter((item) => item !== role)
                            : [...current.roles, role],
                        }))
                      }
                      type="button"
                      variant={
                        draft.roles.includes(role) ? 'secondary' : 'outline'
                      }
                    >
                      {role === 'customer' ? 'مشتری' : 'مسافر'}
                    </Button>
                  ))}
                </div>
              </FormField>
              {mode === 'create' && draft.kind === 'organization' ? (
                <>
                  <FormField
                    description="در فهرست فقط به‌صورت Masked نمایش داده می‌شود."
                    id="customer-primary-phone"
                    label="شماره تماس اصلی"
                  >
                    <Input
                      dir="ltr"
                      id="customer-primary-phone"
                      inputMode="tel"
                      onChange={(event) => setPrimaryPhone(event.target.value)}
                      pattern="\+?[0-9]{10,15}"
                      placeholder="09xxxxxxxxx"
                      type="tel"
                      value={primaryPhone}
                    />
                  </FormField>
                  <FormField
                    description="اختیاری و در نمایش عادی Masked"
                    id="customer-primary-email"
                    label="ایمیل مشتری"
                  >
                    <Input
                      autoComplete="email"
                      dir="ltr"
                      id="customer-primary-email"
                      inputMode="email"
                      onChange={(event) => setPrimaryEmail(event.target.value)}
                      placeholder="customer@example.com"
                      type="email"
                      value={primaryEmail}
                    />
                  </FormField>
                </>
              ) : null}
            </div>
            {customerOnlyEntry && (
              <CustomerBasicFields
                disabled={busy}
                values={{
                  firstName: draft.firstName ?? '',
                  lastName: draft.lastName ?? '',
                  phone: primaryPhone,
                  address,
                }}
                onChange={(field, value) => {
                  if (field === 'phone') setPrimaryPhone(value);
                  else if (field === 'address') setAddress(value);
                  else setDraft((current) => ({ ...current, [field]: value }));
                }}
              />
            )}
            {mode === 'create' &&
            draft.kind === 'person' &&
            !customerOnlyEntry ? (
              <CustomerEntrySheet
                calendarMode={calendarMode}
                onCalendarModeChange={onCalendarModeChange}
                disabled={busy}
                rows={[
                  {
                    key: 'customer',
                    label: 'مشتری اصلی',
                    role: customerRoleLabel(draft.roles),
                    values: {
                      firstName: draft.firstName ?? '',
                      lastName: draft.lastName ?? '',
                      nationalId: draft.nationalId ?? '',
                      birthDate: draft.birthDate ?? '',
                      passportNumber: draft.passportNumber ?? '',
                      phone: primaryPhone,
                      email: primaryEmail,
                    },
                    onChange: (field, value) => {
                      if (field === 'phone') setPrimaryPhone(value);
                      else if (field === 'email') setPrimaryEmail(value);
                      else
                        setDraft((current) => ({ ...current, [field]: value }));
                    },
                  },
                  ...newCompanions.map(
                    (companion, index): CustomerEntryRow => ({
                      key: `companion-${companion.key}`,
                      label: `مسافر ${(index + 1).toLocaleString('fa-IR')}`,
                      readOnly: companion.source === 'primaryCustomer',
                      role:
                        index === 0 ? (
                          <Select
                            value={companion.source}
                            disabled={busy}
                            onValueChange={(value) =>
                              changeCompanionSource(
                                index,
                                value as 'new' | 'primaryCustomer',
                              )
                            }
                          >
                            <SelectTrigger aria-label="روش افزودن مسافر 1">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="new">مسافر جدید</SelectItem>
                              <SelectItem value="primaryCustomer">
                                انتخاب همین مشتری به‌عنوان مسافر
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          'مسافر جدید'
                        ),
                      values:
                        companion.source === 'primaryCustomer'
                          ? {
                              firstName: draft.firstName ?? '',
                              lastName: draft.lastName ?? '',
                              nationalId: draft.nationalId ?? '',
                              birthDate: draft.birthDate ?? '',
                              passportNumber: draft.passportNumber ?? '',
                              phone: primaryPhone,
                              email: primaryEmail,
                            }
                          : companion,
                      onChange: (field, value) =>
                        updateCompanion(index, { [field]: value }),
                      actions: (
                        <div className="flex flex-col gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            aria-expanded={
                              expandedCompanionKey === companion.key
                            }
                            onClick={() =>
                              setExpandedCompanionKey((current) =>
                                current === companion.key
                                  ? null
                                  : companion.key,
                              )
                            }
                          >
                            مدارک / رابطه
                            {companion.documents.length
                              ? ` (${companion.documents.length.toLocaleString('fa-IR')})`
                              : ''}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => removeCompanion(index)}
                          >
                            حذف ردیف
                          </Button>
                        </div>
                      ),
                    }),
                  ),
                ]}
              />
            ) : null}
            {mode === 'create' &&
            draft.kind === 'person' &&
            !customerOnlyEntry ? (
              <Card className="space-y-4 border-primary/20 bg-primary/[0.03] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold">مسافران همراه</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      برای مسافر شماره ۱ می‌توانید اطلاعات همین مشتری را استفاده
                      کنید تا دوباره وارد نشود.
                    </p>
                  </div>
                  <Button
                    disabled={busy}
                    onClick={() => resizeCompanions(newCompanions.length + 1)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <Plus className="size-4" /> افزودن ردیف مسافر
                  </Button>
                </div>
                {newCompanions.length === 0 ? (
                  <EmptyState
                    description="برای ورود اطلاعات نفر بعدی، افزودن ردیف مسافر را بزنید."
                    title="بدون مسافر همراه"
                  />
                ) : (
                  <div className="space-y-3">
                    {newCompanions.map((companion, index) =>
                      expandedCompanionKey === companion.key ? (
                        <Card
                          className="grid gap-3 p-4 sm:grid-cols-2"
                          key={companion.key}
                        >
                          <div className="flex items-center justify-between sm:col-span-2">
                            <p className="font-bold">
                              مسافر همراه {(index + 1).toLocaleString('fa-IR')}
                            </p>
                            <Button
                              onClick={() => removeCompanion(index)}
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              حذف
                            </Button>
                          </div>
                          {companion.source === 'primaryCustomer' ? (
                            <Alert
                              className="sm:col-span-2"
                              title="بدون ورود دوباره اطلاعات"
                              description="اطلاعات از ردیف مشتری اصلی استفاده می‌شود؛ برای تغییر، همان ردیف را ویرایش کنید."
                            />
                          ) : null}
                          <div className="space-y-3 rounded-xl border bg-muted/10 p-3 sm:col-span-2">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <p className="font-bold">مدارک سفر مسافر</p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  پاسپورت، ویزا و مدارک هویتی پس از ثبت به
                                  پرونده همین مسافر متصل می‌شوند.
                                </p>
                              </div>
                              <Button
                                disabled={passengerDocumentOptionsLoading}
                                onClick={() => void addPassengerDocument(index)}
                                size="sm"
                                type="button"
                                variant="outline"
                              >
                                <Upload className="size-4" />
                                {passengerDocumentOptionsLoading
                                  ? 'در حال دریافت…'
                                  : 'افزودن مدرک'}
                              </Button>
                            </div>
                            {companion.documents.length === 0 ? (
                              <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                                مدرکی انتخاب نشده است. افزودن مدرک اختیاری است.
                              </p>
                            ) : null}
                            {companion.documents.map(
                              (document, documentIndex) => {
                                const identityTypes =
                                  passengerDocumentOptions?.documentTypes.filter(
                                    (item) =>
                                      item.domain === 'CUSTOMER_IDENTITY',
                                  ) ?? [];
                                const selectedType = identityTypes.find(
                                  (item) => item.id === document.documentTypeId,
                                );
                                return (
                                  <Card
                                    className="grid gap-3 p-3 md:grid-cols-2"
                                    key={document.key}
                                  >
                                    <div className="flex items-center justify-between md:col-span-2">
                                      <p className="text-sm font-bold">
                                        مدرک{' '}
                                        {(documentIndex + 1).toLocaleString(
                                          'fa-IR',
                                        )}
                                      </p>
                                      <Button
                                        onClick={() =>
                                          removePassengerDocument(
                                            index,
                                            document.key,
                                          )
                                        }
                                        size="sm"
                                        type="button"
                                        variant="ghost"
                                      >
                                        حذف مدرک
                                      </Button>
                                    </div>
                                    <FormField
                                      id={`passenger-${companion.key}-document-${document.key}-file`}
                                      label="تصویر یا فایل مدرک (اختیاری)"
                                    >
                                      <Input
                                        accept={selectedType?.allowedMimeTypes.join(
                                          ',',
                                        )}
                                        id={`passenger-${companion.key}-document-${document.key}-file`}
                                        onChange={(event) => {
                                          const file =
                                            event.target.files?.[0] ?? null;
                                          updatePassengerDocument(
                                            index,
                                            document.key,
                                            {
                                              file,
                                              title:
                                                document.title ||
                                                file?.name.replace(
                                                  /\.[^.]+$/,
                                                  '',
                                                ) ||
                                                '',
                                            },
                                          );
                                        }}
                                        type="file"
                                      />
                                    </FormField>
                                    <FormField
                                      id={`passenger-${companion.key}-document-${document.key}-title`}
                                      label="عنوان مدرک"
                                      required
                                    >
                                      <Input
                                        id={`passenger-${companion.key}-document-${document.key}-title`}
                                        onChange={(event) =>
                                          updatePassengerDocument(
                                            index,
                                            document.key,
                                            { title: event.target.value },
                                          )
                                        }
                                        required
                                        value={document.title}
                                      />
                                    </FormField>
                                    <FormField label="نوع مدرک" required>
                                      <Select
                                        onValueChange={(value) => {
                                          const nextType = identityTypes.find(
                                            (item) => item.id === value,
                                          );
                                          updatePassengerDocument(
                                            index,
                                            document.key,
                                            {
                                              documentTypeId: value,
                                              confidentiality:
                                                nextType?.defaultConfidentiality ??
                                                document.confidentiality,
                                              validUntil:
                                                nextType?.requiresExpiry
                                                  ? document.validUntil
                                                  : '',
                                            },
                                          );
                                        }}
                                        value={document.documentTypeId}
                                      >
                                        <SelectTrigger
                                          aria-label={`نوع مدرک مسافر ${index + 1}`}
                                        >
                                          <SelectValue placeholder="انتخاب نوع مدرک" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {identityTypes.map((type) => (
                                            <SelectItem
                                              key={type.id}
                                              value={type.id}
                                            >
                                              {type.name}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    </FormField>
                                    <FormField label="دسته‌بندی" required>
                                      <Select
                                        onValueChange={(value) =>
                                          updatePassengerDocument(
                                            index,
                                            document.key,
                                            { categoryId: value },
                                          )
                                        }
                                        value={document.categoryId}
                                      >
                                        <SelectTrigger
                                          aria-label={`دسته‌بندی مدرک مسافر ${index + 1}`}
                                        >
                                          <SelectValue placeholder="انتخاب دسته‌بندی" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {passengerDocumentOptions?.categories.map(
                                            (category) => (
                                              <SelectItem
                                                key={category.id}
                                                value={category.id}
                                              >
                                                {category.name}
                                              </SelectItem>
                                            ),
                                          )}
                                        </SelectContent>
                                      </Select>
                                    </FormField>
                                    <CustomerDateField
                                      id={`passenger-${companion.key}-document-${document.key}-expiry`}
                                      label="تاریخ انقضا"
                                      mode={calendarMode}
                                      onModeChange={onCalendarModeChange}
                                      onChange={(value) =>
                                        updatePassengerDocument(
                                          index,
                                          document.key,
                                          {
                                            validUntil: value,
                                          },
                                        )
                                      }
                                      value={document.validUntil}
                                    />
                                    <FormField label="محرمانگی" required>
                                      <Select
                                        onValueChange={(value) =>
                                          updatePassengerDocument(
                                            index,
                                            document.key,
                                            { confidentiality: value },
                                          )
                                        }
                                        value={document.confidentiality}
                                      >
                                        <SelectTrigger
                                          aria-label={`محرمانگی مدرک مسافر ${index + 1}`}
                                        >
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="INTERNAL">
                                            داخلی
                                          </SelectItem>
                                          <SelectItem value="CONFIDENTIAL">
                                            محرمانه
                                          </SelectItem>
                                          <SelectItem value="RESTRICTED">
                                            بسیار محدود
                                          </SelectItem>
                                        </SelectContent>
                                      </Select>
                                    </FormField>
                                  </Card>
                                );
                              },
                            )}
                          </div>
                          <FormField label="رابطه با مشتری">
                            <Select
                              onValueChange={(value) =>
                                updateCompanion(index, {
                                  relationshipType:
                                    value as CustomerRelationshipType,
                                })
                              }
                              value={companion.relationshipType}
                            >
                              <SelectTrigger
                                aria-label={`نوع رابطه مسافر ${index + 1}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="family">خانواده</SelectItem>
                                <SelectItem value="companion">
                                  همراه مشتری (پیش‌فرض)
                                </SelectItem>
                                <SelectItem value="guardian">سرپرست</SelectItem>
                                <SelectItem value="dependent">
                                  تحت تکفل
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </FormField>
                        </Card>
                      ) : null,
                    )}
                  </div>
                )}
              </Card>
            ) : null}
            {!readonly ? (
              <Button
                className="w-full sm:w-auto"
                disabled={busy}
                type="submit"
              >
                {mode === 'create'
                  ? newCompanions.length
                    ? 'ثبت همه'
                    : 'ثبت مشتری'
                  : 'ذخیره با کنترل نسخه'}
              </Button>
            ) : null}
          </fieldset>
        </form>

        {customer ? (
          <Tabs
            className="mt-6"
            dir="rtl"
            onValueChange={(value) => {
              const tab = value as CustomerTab;
              sensitiveRequestId.current += 1;
              setRevealedDetail(null);
              setSensitiveFeedback(null);
              onTabChange(tab);
            }}
            value={activeTab}
          >
            <TabsList className="flex w-full flex-wrap justify-start">
              <TabsTrigger value="overview">نمای کلی</TabsTrigger>
              <TabsTrigger value="dossier">پرونده ۳۶۰ درجه</TabsTrigger>
              <TabsTrigger value="contacts">تماس‌ها</TabsTrigger>
              <TabsTrigger value="addresses">نشانی‌ها</TabsTrigger>
              <TabsTrigger value="consents">رضایت</TabsTrigger>
              <TabsTrigger value="companions">همراهان</TabsTrigger>
              <TabsTrigger value="status-history">تاریخچه وضعیت</TabsTrigger>
              <TabsTrigger value="duplicates">موارد مشابه</TabsTrigger>
              <TabsTrigger value="activity">فعالیت‌ها</TabsTrigger>
              <TabsTrigger value="audit">Audit</TabsTrigger>
            </TabsList>
            <TabsContent className="space-y-3" value="overview">
              <Card className="grid gap-3 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">وضعیت</p>
                  <Badge>
                    {customer.status === 'active' ? 'فعال' : 'غیرفعال'}
                  </Badge>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">نوع پرونده</p>
                  <p className="text-sm">
                    {customer.roles.includes('passenger') &&
                    customer.organizationId
                      ? 'مسافر سازمانی'
                      : customer.roles.includes('passenger')
                        ? 'مسافر شخصی'
                        : 'مشتری حقیقی'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">کد ملی</p>
                  <p dir="ltr" className="text-right font-mono">
                    {nationalIdDisplay ?? 'ثبت نشده'}
                  </p>
                  {customer.maskedNationalId ? (
                    <Badge className="mt-2">
                      {overviewIdentity?.nationalId
                        ? 'نمایش Audit‌شده'
                        : 'ماسک‌شده'}
                    </Badge>
                  ) : null}
                  <p className="mt-3 text-xs text-muted-foreground">کد مشتری</p>
                  <p dir="ltr" className="text-right font-mono">
                    {customer.customerCode ?? '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">شماره پاسپورت</p>
                  <p dir="ltr" className="text-right font-mono">
                    {passportDisplay ?? 'ثبت نشده'}
                  </p>
                  {customer.maskedPassportNumber ? (
                    <Badge className="mt-2">
                      {overviewIdentity?.passportNumber
                        ? 'نمایش Audit‌شده'
                        : 'ماسک‌شده'}
                    </Badge>
                  ) : null}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">تاریخ ایجاد</p>
                  <p>{formatCustomerDate(customer.createdAt, calendarMode)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">آخرین ویرایش</p>
                  <p>{formatCustomerDate(customer.updatedAt, calendarMode)}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <ShoppingBag className="size-4 text-primary" />
                    آخرین تاریخ خرید مشتری
                  </p>
                  <p className="mt-1 font-semibold">—</p>
                </div>
              </Card>
              {overviewIdentity?.error ? (
                <p role="alert">{overviewIdentity.error}</p>
              ) : null}
            </TabsContent>
            <TabsContent className="space-y-4" value="dossier">
              {customer ? <CustomerDocumentsPanel customer={customer} /> : null}

              {customer ? (
                <CustomerDossierPanel customerId={customer.id} />
              ) : null}
              <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
                <Button
                  onClick={() => {
                    sensitiveRequestId.current += 1;
                    setRevealedDetail(null);
                    onTabChange('activity');
                  }}
                  type="button"
                  variant="outline"
                >
                  مشاهده Timeline
                </Button>
              </Card>
            </TabsContent>
            <TabsContent className="space-y-3" value="contacts">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
                <div>
                  <p className="font-semibold">نمایش امن شماره تماس</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    دلیل ثبت‌شده در Audit: درخواست پشتیبانی
                  </p>
                </div>
                <Button
                  disabled={busy}
                  onClick={() => void revealSensitive()}
                  type="button"
                  variant="outline"
                >
                  <Eye className="size-4" />
                  نمایش شماره کامل
                </Button>
              </div>
              {sensitiveFeedback ? (
                <Alert
                  className="mt-3"
                  description={sensitiveFeedback.message}
                  title={
                    sensitiveFeedback.kind === 'success'
                      ? 'شماره نمایش داده شد'
                      : 'نمایش شماره انجام نشد'
                  }
                  tone={sensitiveFeedback.kind === 'success' ? 'info' : 'error'}
                >
                  {sensitiveFeedback.kind === 'unauthorized' ? (
                    <a
                      className={buttonVariants({
                        className: 'mt-3',
                        size: 'sm',
                      })}
                      href="/login?next=%2Fcustomers"
                    >
                      ورود دوباره
                    </a>
                  ) : null}
                </Alert>
              ) : null}

              {revealedDetail ? (
                <Button
                  onClick={() => {
                    sensitiveRequestId.current += 1;
                    setRevealedDetail(null);
                    setSensitiveFeedback(null);
                  }}
                  type="button"
                  size="sm"
                  variant="outline"
                >
                  پنهان‌کردن شماره‌ها
                </Button>
              ) : null}
              {displayedCustomer?.contacts.map((item) => {
                const callHref = contactCallHref(item, Boolean(revealedDetail));
                return (
                  <Card
                    className="flex flex-wrap items-center justify-between gap-3 p-3"
                    key={item.id}
                  >
                    <div>
                      <p className="font-bold" dir="ltr">
                        {contactDisplayValue(item, Boolean(revealedDetail))}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {item.type === 'email' ? 'ایمیل' : 'تلفن'} ·{' '}
                        {item.label ?? 'بدون برچسب'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge>
                        {revealedDetail && item.value
                          ? 'نمایش کامل'
                          : 'پنهان‌شده'}
                      </Badge>
                      {callHref ? (
                        <a
                          className={buttonVariants({ size: 'sm' })}
                          href={callHref}
                        >
                          <Phone aria-hidden="true" className="size-4" />
                          تماس
                        </a>
                      ) : null}
                    </div>
                  </Card>
                );
              })}
              {displayedCustomer?.contacts.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">
                  شماره تماس یا ایمیلی برای این شخص ثبت نشده است.
                </p>
              ) : null}
              {!readonly ? (
                <Card className="grid gap-3 p-4 sm:grid-cols-3">
                  <FormField label="نوع تماس">
                    <Select
                      onValueChange={(value) =>
                        setContactType(value as CustomerContactType)
                      }
                      value={contactType}
                    >
                      <SelectTrigger aria-label="نوع تماس">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="phone">تلفن</SelectItem>
                        <SelectItem value="email">ایمیل</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField id="contact-label" label="برچسب">
                    <Input
                      id="contact-label"
                      onChange={(event) => setContactLabel(event.target.value)}
                      value={contactLabel}
                    />
                  </FormField>
                  <FormField id="contact-value" label="مقدار" required>
                    <Input
                      dir="ltr"
                      id="contact-value"
                      onChange={(event) => setContact(event.target.value)}
                      value={contact}
                    />
                  </FormField>
                  <Button
                    disabled={busy}
                    onClick={() => void addContact()}
                    type="button"
                  >
                    افزودن تماس
                  </Button>
                </Card>
              ) : null}
            </TabsContent>
            <TabsContent className="space-y-3" value="addresses">
              {customer.addresses.map((item) => (
                <Card className="p-3" key={item.id}>
                  <p className="font-bold">{item.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {masters.cities.find((record) => record.id === item.cityId)
                      ?.name ?? 'بدون مرجع شهر'}{' '}
                    · {item.type}
                  </p>
                </Card>
              ))}
              {!readonly ? (
                <Card className="grid gap-3 p-4 sm:grid-cols-2">
                  <FormField label="نوع نشانی">
                    <Select
                      onValueChange={(value) =>
                        setAddressType(value as CustomerAddressType)
                      }
                      value={addressType}
                    >
                      <SelectTrigger aria-label="نوع نشانی">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="home">منزل</SelectItem>
                        <SelectItem value="work">محل کار</SelectItem>
                        <SelectItem value="billing">صورتحساب</SelectItem>
                        <SelectItem value="other">سایر</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField id="address-label" label="برچسب نشانی" required>
                    <Input
                      id="address-label"
                      onChange={(event) => setAddress(event.target.value)}
                      value={address}
                    />
                  </FormField>
                  <FormField label="کشور">
                    <Select
                      onValueChange={(value) => {
                        setCountryId(value);
                        setCityId('');
                      }}
                      value={countryId}
                    >
                      <SelectTrigger aria-label="کشور نشانی">
                        <SelectValue placeholder="انتخاب کشور" />
                      </SelectTrigger>
                      <SelectContent>
                        {masters.countries
                          .filter((record) => record.status === 'active')
                          .map((record) => (
                            <SelectItem key={record.id} value={record.id}>
                              {record.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField label="شهر">
                    <Select onValueChange={setCityId} value={cityId}>
                      <SelectTrigger aria-label="شهر نشانی">
                        <SelectValue placeholder="انتخاب شهر" />
                      </SelectTrigger>
                      <SelectContent>
                        {masters.cities
                          .filter(
                            (record) =>
                              record.status === 'active' &&
                              (!countryId ||
                                String(record.attributes.countryId ?? '') ===
                                  countryId),
                          )
                          .map((record) => (
                            <SelectItem key={record.id} value={record.id}>
                              {record.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <Button
                    disabled={busy}
                    onClick={() => void addAddress()}
                    type="button"
                  >
                    افزودن نشانی
                  </Button>
                </Card>
              ) : null}
            </TabsContent>
            <TabsContent className="space-y-3" value="consents">
              {customer.consents.map((item) => (
                <Card className="p-3" key={item.id}>
                  <p className="font-bold">
                    {item.status === 'granted'
                      ? 'رضایت ثبت‌شده'
                      : 'رضایت لغوشده'}{' '}
                    · {item.channel}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(item.occurredAt).toLocaleString('fa-IR')} ·{' '}
                    {item.source} · {item.reason}
                  </p>
                </Card>
              ))}
              {!readonly ? (
                <Card className="grid gap-3 p-4 sm:grid-cols-3">
                  <FormField label="کانال">
                    <Select
                      onValueChange={(value) =>
                        setConsentChannel(value as CustomerConsentChannel)
                      }
                      value={consentChannel}
                    >
                      <SelectTrigger aria-label="کانال رضایت">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">همه</SelectItem>
                        <SelectItem value="sms">پیامک</SelectItem>
                        <SelectItem value="email">ایمیل</SelectItem>
                        <SelectItem value="phone">تلفن</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField id="consent-source" label="منبع" required>
                    <Input
                      id="consent-source"
                      onChange={(event) => setConsentSource(event.target.value)}
                      value={consentSource}
                    />
                  </FormField>
                  <FormField id="consent-reason" label="دلیل">
                    <Input
                      id="consent-reason"
                      maxLength={500}
                      onChange={(event) => setConsentReason(event.target.value)}
                      value={consentReason}
                    />
                  </FormField>
                  <div className="flex gap-2 sm:col-span-3">
                    <Button
                      disabled={busy}
                      onClick={() => void addConsent('granted')}
                      type="button"
                      variant="outline"
                    >
                      ثبت رضایت
                    </Button>
                    <Button
                      disabled={busy}
                      onClick={() => void addConsent('revoked')}
                      type="button"
                      variant="outline"
                    >
                      لغو رضایت
                    </Button>
                    <Button
                      disabled
                      size="sm"
                      title="Merge واقعی تا تصمیم امنیت و محصول مسدود است"
                      variant="ghost"
                    >
                      اجرای Merge
                    </Button>
                  </div>
                </Card>
              ) : null}
            </TabsContent>
            <TabsContent className="space-y-3" value="companions">
              {customer.companions.map((item) => (
                <Card className="p-3" key={item.id}>
                  <p className="font-bold">{item.relatedDisplayName}</p>
                </Card>
              ))}
              {!readonly ? (
                <Card className="grid gap-3 p-4 sm:grid-cols-2">
                  <FormField id="companion-search" label="جست‌وجوی مشتری همراه">
                    <Input
                      id="companion-search"
                      onChange={(event) =>
                        setCompanionSearch(event.target.value)
                      }
                      placeholder="نام یا تماس ماسک‌شده"
                      value={companionSearch}
                    />
                  </FormField>
                  <FormField label="نوع رابطه">
                    <Select
                      onValueChange={(value) =>
                        setRelationshipType(value as CustomerRelationshipType)
                      }
                      value={relationshipType}
                    >
                      <SelectTrigger aria-label="نوع رابطه همراه">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="family">خانواده</SelectItem>
                        <SelectItem value="companion">همراه</SelectItem>
                        <SelectItem value="guardian">سرپرست</SelectItem>
                        <SelectItem value="dependent">تحت تکفل</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField label="انتخاب مشتری">
                    <Select onValueChange={setCompanionId} value={companionId}>
                      <SelectTrigger aria-label="انتخاب مشتری همراه">
                        <SelectValue placeholder="انتخاب از نتایج" />
                      </SelectTrigger>
                      <SelectContent>
                        {(companionSearch.trim() ? companionOptions : []).map(
                          (record) => (
                            <SelectItem key={record.id} value={record.id}>
                              {record.displayName}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <Button
                    disabled={busy || !companionId}
                    onClick={() => void addCompanion()}
                    type="button"
                  >
                    ثبت رابطه
                  </Button>
                </Card>
              ) : null}
            </TabsContent>
            <TabsContent className="space-y-3" value="duplicates">
              <Button
                disabled={busy}
                onClick={() => void detectDuplicates()}
                type="button"
                variant="outline"
              >
                <AlertTriangle className="size-4" />
                تشخیص موارد مشابه
              </Button>
              {duplicates.map((candidate) => (
                <Card className="p-3" key={candidate.id}>
                  <p className="font-bold">
                    {candidate.candidateDisplayName} · امتیاز{' '}
                    {candidate.score.toLocaleString('fa-IR')}٪
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {candidate.reasons.join('، ')}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button
                      disabled={busy || readonly}
                      onClick={() =>
                        void review(candidate, 'confirmed-distinct')
                      }
                      size="sm"
                      variant="outline"
                    >
                      متمایز هستند
                    </Button>
                    <Button
                      disabled={busy || readonly}
                      onClick={() => void review(candidate, 'merge-proposed')}
                      size="sm"
                      variant="outline"
                    >
                      ثبت پیشنهاد ادغام
                    </Button>
                  </div>
                </Card>
              ))}
            </TabsContent>
            <TabsContent className="space-y-3" value="status-history">
              {historyState === 'loading' ? (
                <Skeleton className="h-24 w-full" />
              ) : historyState === 'unauthorized' ? (
                <ErrorState
                  title="نیاز به ورود دوباره"
                  description="نشست ورود معتبر نیست."
                  action={
                    <a
                      className={buttonVariants({ size: 'sm' })}
                      href="/login?next=%2Fcustomers"
                    >
                      ورود دوباره
                    </a>
                  }
                />
              ) : historyState === 'forbidden' ? (
                <EmptyState
                  description="مجوز مشاهده تاریخچه این مشتری وجود ندارد."
                  icon={Ban}
                  title="دسترسی محدود"
                />
              ) : historyState === 'error' ? (
                <ErrorState
                  action={
                    <Button onClick={() => void loadTimelines()} size="sm">
                      تلاش دوباره
                    </Button>
                  }
                  description="دریافت تاریخچه وضعیت ناموفق بود."
                  title="خطا در Timeline"
                />
              ) : statusHistory.length === 0 ? (
                <EmptyState
                  description="برای این مشتری تغییر وضعیتی ثبت نشده است."
                  title="تاریخچه وضعیت خالی است"
                />
              ) : (
                statusHistory.map((entry) => (
                  <Card className="p-3" key={entry.id}>
                    <p className="font-bold">
                      {entry.fromStatus === 'none'
                        ? 'ایجاد فعال'
                        : `${entry.fromStatus === 'active' ? 'فعال' : 'غیرفعال'} ← ${entry.toStatus === 'active' ? 'فعال' : 'غیرفعال'}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {entry.reason} · {entry.actor.displayName} ·{' '}
                      {new Date(entry.occurredAt).toLocaleString('fa-IR')}
                    </p>
                  </Card>
                ))
              )}
            </TabsContent>
            <TabsContent className="space-y-3" value="activity">
              {activityState === 'loading' ? (
                <Skeleton className="h-24 w-full" />
              ) : activityState === 'unauthorized' ? (
                <ErrorState
                  title="نیاز به ورود دوباره"
                  description="نشست ورود معتبر نیست."
                  action={
                    <a
                      className={buttonVariants({ size: 'sm' })}
                      href="/login?next=%2Fcustomers"
                    >
                      ورود دوباره
                    </a>
                  }
                />
              ) : activityState === 'forbidden' ? (
                <EmptyState
                  description="مجوز مشاهده Timeline این مشتری وجود ندارد."
                  icon={Ban}
                  title="دسترسی محدود"
                />
              ) : activityState === 'error' ? (
                <ErrorState
                  action={
                    <Button onClick={() => void loadTimelines()} size="sm">
                      تلاش دوباره
                    </Button>
                  }
                  description="دریافت فعالیت‌های واقعی Customers ناموفق بود."
                  title="خطا در Timeline"
                />
              ) : activities.length === 0 ? (
                <EmptyState
                  description="فعالیت واقعی قابل نمایش برای این مشتری وجود ندارد."
                  title="Timeline خالی است"
                />
              ) : (
                activities.map((entry) => (
                  <Card className="p-3" key={entry.id}>
                    <p className="font-bold">{entry.title}</p>
                    <p className="text-sm">{entry.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {entry.actor.displayName} ·{' '}
                      {new Date(entry.occurredAt).toLocaleString('fa-IR')}
                    </p>
                  </Card>
                ))
              )}
            </TabsContent>
            <TabsContent className="space-y-3" value="audit">
              {auditState === 'loading' ? (
                <Skeleton className="h-24 w-full" />
              ) : auditState === 'unauthorized' ? (
                <ErrorState
                  title="نیاز به ورود دوباره"
                  description="نشست ورود معتبر نیست."
                  action={
                    <a
                      className={buttonVariants({ size: 'sm' })}
                      href="/login?next=%2Fcustomers"
                    >
                      ورود دوباره
                    </a>
                  }
                />
              ) : auditState === 'forbidden' ? (
                <EmptyState
                  description="نمایش Audit به مجوز iam.audit.read نیاز دارد."
                  icon={Ban}
                  title="دسترسی Audit وجود ندارد"
                />
              ) : auditState === 'error' ? (
                <ErrorState
                  action={
                    <Button onClick={() => void loadTimelines()} size="sm">
                      تلاش دوباره
                    </Button>
                  }
                  description="دریافت Audit امن ناموفق بود."
                  title="خطا در Audit"
                />
              ) : auditEvents.length === 0 ? (
                <EmptyState
                  description="رخداد Audit قابل نمایش وجود ندارد."
                  title="Audit خالی است"
                />
              ) : (
                auditEvents.map((entry) => (
                  <Card className="p-3" key={entry.id}>
                    <p className="font-mono text-sm" dir="ltr">
                      {entry.action}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {entry.actor.displayName} · {entry.reason ?? 'بدون دلیل'}{' '}
                      · {new Date(entry.occurredAt).toLocaleString('fa-IR')}
                    </p>
                  </Card>
                ))
              )}
            </TabsContent>
          </Tabs>
        ) : null}

        <div className="mt-6 flex justify-end">
          <DialogClose asChild>
            <Button type="button" variant="ghost">
              بستن
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CustomerWorkspace() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCustomerId = safeCustomerId(searchParams.get('customerId'));
  const initialTab = searchParams.get('tab');
  const [records, setRecords] = useState<readonly CustomerSummary[]>([]);
  const [metrics, setMetrics] = useState<CustomerListMetrics>(emptyMetrics);
  const [requestState, setRequestState] = useState<RequestState>('loading');
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState(
    () => safeCustomerId(searchParams.get('branchId')) ?? 'all',
  );
  const [allowedBranchIds, setAllowedBranchIds] = useState<readonly string[]>(
    [],
  );
  const [branchReferences, setBranchReferences] = useState<
    readonly BranchReference[]
  >([]);
  const [branchNamesState, setBranchNamesState] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const [branchNamesAttempt, setBranchNamesAttempt] = useState(0);
  const branchOptions = customerBranchOptions(
    allowedBranchIds,
    branchReferences,
  );

  useEffect(() => {
    let cancelled = false;
    void customersApi
      .branchReferences()
      .then((references) => {
        if (cancelled) return;
        setBranchReferences(references);
        setBranchNamesState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setBranchReferences([]);
        setBranchNamesState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [branchNamesAttempt]);
  const [calendarMode, setCalendarMode] = useState<CustomerCalendarMode>(
    () =>
      (searchParams.get('calendar') === 'persian'
        ? 'persian'
        : 'gregorian') as CustomerCalendarMode,
  );
  const [acquaintanceMethodId, setAcquaintanceMethodId] = useState(
    () => searchParams.get('acquaintanceMethodId') ?? 'all',
  );
  const [acquaintanceMethods, setAcquaintanceMethods] = useState<
    readonly MasterDataRecord[]
  >([]);
  const [createdFrom, setCreatedFrom] = useState(
    () => searchParams.get('createdFrom') ?? '',
  );
  const [createdTo, setCreatedTo] = useState(
    () => searchParams.get('createdTo') ?? '',
  );
  const [sortBy, setSortBy] = useState<CustomerListQuery['sortBy']>(() => {
    const value = searchParams.get('sortBy');
    return value === 'displayName' || value === 'createdAt'
      ? value
      : 'updatedAt';
  });
  const [sortDirection, setSortDirection] = useState<
    CustomerListQuery['sortDirection']
  >(() => (searchParams.get('sortDirection') === 'asc' ? 'asc' : 'desc'));
  const [page, setPage] = useState(() =>
    Math.max(1, Number(searchParams.get('page')) || 1),
  );
  const [total, setTotal] = useState(0);
  const [formMode, setFormMode] = useState<FormMode | null>(() =>
    initialCustomerId ? 'view' : null,
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    initialCustomerId,
  );
  const [selected, setSelected] = useState<CustomerDetail | undefined>();
  const [activeTab, setActiveTab] = useState<CustomerTab>(() =>
    customerTabs.includes(initialTab as CustomerTab)
      ? (initialTab as CustomerTab)
      : 'overview',
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [revealedListContact, setRevealedListContact] = useState<{
    customerId: string;
    value: string;
  } | null>(null);
  const [revealingListContactId, setRevealingListContactId] = useState<
    string | null
  >(null);
  const listSensitiveRequestId = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importPreview, setImportPreview] = useState<
    CustomerImportPreviewRow[] | null
  >(null);
  const [importProgress, setImportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void listMasterData('acquaintance-methods')
      .then((response) => setAcquaintanceMethods(response.data))
      .catch(() => setAcquaintanceMethods([]));
  }, []);

  useEffect(() => {
    const remask = () => {
      listSensitiveRequestId.current += 1;
      setRevealedListContact(null);
      setRevealingListContactId(null);
    };
    const timer = revealedListContact
      ? window.setTimeout(remask, 60_000)
      : undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') remask();
    };
    window.addEventListener('blur', remask);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('blur', remask);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [revealedListContact]);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set('branchId', branchId);
    params.set('calendar', calendarMode);
    params.set('acquaintanceMethodId', acquaintanceMethodId);
    if (createdFrom) params.set('createdFrom', createdFrom);
    if (createdTo) params.set('createdTo', createdTo);
    params.set('sortBy', sortBy);
    params.set('sortDirection', sortDirection);
    params.set('page', String(page));
    if (selectedId) {
      params.set('customerId', selectedId);
      params.set('tab', activeTab);
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [
    acquaintanceMethodId,
    activeTab,
    branchId,
    calendarMode,
    createdFrom,
    createdTo,
    page,
    pathname,
    router,
    selectedId,
    sortBy,
    sortDirection,
  ]);

  const load = useCallback(async () => {
    listSensitiveRequestId.current += 1;
    setRevealedListContact(null);
    setRevealingListContactId(null);
    setRequestState('loading');
    try {
      const response = await customersApi.list({
        search,
        kind: 'all',
        status: 'all',
        role: 'all',
        branchId,
        acquaintanceMethodId,
        createdFrom: createdFrom || null,
        createdTo: createdTo || null,
        updatedFrom: null,
        updatedTo: null,
        sortBy,
        sortDirection,
        page,
        pageSize,
      });
      setRecords(response.data);
      setAllowedBranchIds(response.meta.allowedBranchIds ?? []);
      setTotal(response.meta.total);
      setMetrics(response.meta.metrics);
      setRequestState('ready');
    } catch (error) {
      setRecords([]);
      setMetrics(emptyMetrics);
      setRequestState(customerListFailureState(error));
    }
  }, [
    acquaintanceMethodId,
    createdFrom,
    createdTo,
    branchId,
    page,
    search,
    sortBy,
    sortDirection,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function open(
    mode: FormMode,
    id?: string,
    tab: CustomerTab = 'overview',
  ) {
    if (id) {
      setSelected(undefined);
      setSelectedId(id);
      setActiveTab(tab);
      setFormMode(mode);
      try {
        setSelected((await customersApi.detail(id)).data);
      } catch (error) {
        setNotice(
          error instanceof Error
            ? error.message
            : 'دریافت Customer 360 ناموفق بود.',
        );
        setFormMode(null);
        setSelectedId(null);
        return;
      }
    } else {
      setSelected(undefined);
      setSelectedId(null);
    }
    setFormMode(mode);
  }

  useEffect(() => {
    if (!selectedId || selected?.id === selectedId) return;
    let active = true;
    void customersApi
      .detail(selectedId)
      .then((response) => {
        if (active) setSelected(response.data);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setNotice(
          error instanceof Error
            ? error.message
            : 'دریافت Deep Link مشتری ناموفق بود.',
        );
        setFormMode(null);
        setSelectedId(null);
      });
    return () => {
      active = false;
    };
  }, [selected, selectedId]);

  async function refreshAfter(message: string) {
    setNotice(message);
    setFormMode(null);
    setSelectedId(null);
    setSelected(undefined);
    await load();
  }

  async function remove(record: CustomerSummary) {
    try {
      await customersApi.remove(record.id, record.version);
      setNotice(`پرونده «${record.displayName}» حذف شد.`);
      if (page > 1 && records.length === 1) setPage(page - 1);
      else await load();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : 'حذف پرونده ناموفق بود.',
      );
    }
  }

  async function toggle(record: CustomerSummary) {
    try {
      await customersApi.status(record.id, {
        status: record.status === 'active' ? 'inactive' : 'active',
        version: record.version,
        reason:
          record.status === 'active'
            ? 'manual-deactivation'
            : 'manual-activation',
      });
      setNotice('وضعیت مشتری با Audit و کنترل نسخه تغییر کرد.');
      await load();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : 'تغییر وضعیت ناموفق بود.',
      );
    }
  }

  async function revealListPrimaryContact(record: CustomerSummary) {
    if (revealedListContact?.customerId === record.id) {
      listSensitiveRequestId.current += 1;
      setRevealedListContact(null);
      return;
    }
    const requestId = ++listSensitiveRequestId.current;
    setRevealingListContactId(record.id);
    setNotice(null);
    try {
      const detail = (
        await customersApi.detail(record.id, CUSTOMER_SUPPORT_REQUEST_REASON)
      ).data;
      if (requestId !== listSensitiveRequestId.current) return;
      const phone =
        detail.contacts.find(
          (contact) =>
            contact.type === 'phone' && contact.isPrimary && contact.value,
        ) ??
        detail.contacts.find(
          (contact) => contact.type === 'phone' && contact.value,
        );
      if (!phone?.value) {
        setNotice('شماره تلفن کاملی برای این شخص ثبت نشده است.');
        return;
      }
      setRevealedListContact({ customerId: record.id, value: phone.value });
      setNotice('شماره کامل نمایش داده شد و مشاهده آن در Audit ثبت شد.');
    } catch (error) {
      if (requestId !== listSensitiveRequestId.current) return;
      setNotice(customerSensitiveRevealFeedback(error).message);
    } finally {
      if (requestId === listSensitiveRequestId.current) {
        setRevealingListContactId(null);
      }
    }
  }

  async function exportFilteredCustomers() {
    setExporting(true);
    setNotice(null);
    try {
      const exportQuery: CustomerListQuery = {
        search,
        kind: 'all',
        status: 'all',
        role: 'all',
        branchId,
        acquaintanceMethodId,
        createdFrom: createdFrom || null,
        createdTo: createdTo || null,
        updatedFrom: null,
        updatedTo: null,
        sortBy,
        sortDirection,
        page: 1,
        pageSize: exportPageSize,
      };
      const firstPage = await customersApi.list(exportQuery);
      const exportRecords = [...firstPage.data];
      const exportPageCount = Math.ceil(firstPage.meta.total / exportPageSize);
      for (let exportPage = 2; exportPage <= exportPageCount; exportPage += 1) {
        const response = await customersApi.list({
          ...exportQuery,
          page: exportPage,
        });
        exportRecords.push(...response.data);
      }
      const revealedSensitiveValues = new Map<
        string,
        { nationalId: string; primaryPhone: string }
      >();
      for (const record of exportRecords) {
        const detail = (
          await customersApi.detail(record.id, CUSTOMER_SUPPORT_REQUEST_REASON)
        ).data;
        const primaryPhone =
          detail.contacts.find(
            (contact) =>
              contact.type === 'phone' && contact.isPrimary && contact.value,
          ) ??
          detail.contacts.find(
            (contact) => contact.type === 'phone' && contact.value,
          );
        revealedSensitiveValues.set(record.id, {
          nationalId: detail.nationalId?.trim() || 'ثبت نشده',
          primaryPhone: primaryPhone?.value?.trim() || 'بدون تماس',
        });
      }
      const rows = exportRecords.map((record) => [
        record.displayName,
        revealedSensitiveValues.get(record.id)?.nationalId ?? 'ثبت نشده',
        revealedSensitiveValues.get(record.id)?.primaryPhone ?? 'بدون تماس',
        record.status === 'active' ? 'فعال' : 'غیرفعال',
        record.roles
          .map((item) => (item === 'customer' ? 'مشتری' : 'مسافر'))
          .join('، '),
        record.currentConsentStatus === 'granted'
          ? 'ثبت‌شده'
          : record.currentConsentStatus === 'revoked'
            ? 'لغوشده'
            : 'ثبت‌نشده',
        formatCustomerDate(record.createdAt, calendarMode),
        formatCustomerDate(record.updatedAt, calendarMode),
      ]);
      downloadCustomerXlsx(
        `customers-sensitive-${new Date().toISOString().slice(0, 10)}.xlsx`,
        [
          [
            'نام مشتری',
            'کد ملی',
            'شماره تماس',
            'وضعیت',
            'نقش‌ها',
            'رضایت',
            'تاریخ ایجاد',
            'آخرین تغییر',
          ],
          ...rows,
        ],
      );
      downloadStarted('خروجی اکسل مشتریان');
      setNotice(
        `خروجی حساس XLSX همه ${exportRecords.length.toLocaleString('fa-IR')} رکورد مطابق فیلترهای فعال، همراه با کد ملی و شماره تماس کامل ساخته شد؛ دلیل «درخواست پشتیبانی» برای هر مشاهده در Audit ثبت شد.`,
      );
    } catch (error) {
      downloadFailed('خروجی اکسل مشتریان', error);
      setNotice(customerSensitiveRevealFeedback(error).message);
    } finally {
      setExporting(false);
    }
  }

  async function importCustomers(file: File) {
    setImporting(true);
    setNotice(null);
    try {
      setImportPreview(previewCustomerImport(await parseCustomerXlsx(file)));
    } catch {
      showActionResult(
        'بررسی فایل مشتریان',
        'فایل آماده ثبت نیست. جزئیات خطا را بررسی کنید.',
        'warning',
      );
      setNotice(
        'فایل XLSX خوانده نشد؛ قالب، حجم و نبود فرمول یا محتوای فعال را بررسی کنید.',
      );
    } finally {
      setImporting(false);
    }
  }

  async function commitCustomerImport() {
    if (!importPreview || importing) return;
    const accepted = importPreview.filter((item) => !item.errors.length);
    const rows = accepted.map((item) => item.row);
    if (!rows.length) return;
    setImporting(true);
    setNotice(null);
    try {
      let imported = 0;
      const failures: string[] = [];
      const warnings: string[] = [];
      setImportProgress({ completed: 0, total: rows.length });
      for (const [index, row] of rows.entries()) {
        const rowNumber = accepted[index]!.rowNumber;
        const nameParts = row.name.split(/\s+/).filter(Boolean);
        if (nameParts.length < 2) {
          failures.push(
            `ردیف ${rowNumber}: نام باید شامل نام و نام خانوادگی باشد.`,
          );
          continue;
        }
        if (!isValidIranianNationalId(row.nationalId)) {
          failures.push(`ردیف ${rowNumber}: کد ملی معتبر نیست.`);
          continue;
        }
        if (row.phone && !/^\+?[0-9]{10,15}$/.test(row.phone)) {
          failures.push(`ردیف ${rowNumber}: شماره تماس معتبر نیست.`);
          continue;
        }
        const emailIsValid =
          !row.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email);
        if (!emailIsValid)
          warnings.push(`ردیف ${rowNumber}: ایمیل نامعتبر نادیده گرفته شد.`);
        if (row.birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(row.birthDate)) {
          failures.push(`ردیف ${rowNumber}: تاریخ باید YYYY-MM-DD باشد.`);
          continue;
        }
        const lastName = nameParts.at(-1)!;
        const firstName = nameParts.slice(0, -1).join(' ');
        try {
          let created = (
            await customersApi.create(
              {
                kind: 'person',
                firstName,
                lastName,
                displayName: row.name,
                nationalId: normalizeNationalId(row.nationalId),
                birthDate: row.birthDate || null,
                roles: ['customer'],
                acquaintanceMethodId: null,
              },
              undefined,
              'defer',
            )
          ).data;
          if (row.phone) {
            created = (
              await customersApi.addContact(
                created.id,
                {
                  type: 'phone',
                  value: row.phone,
                  label: 'اصلی',
                  isPrimary: true,
                  version: created.version,
                },
                'defer',
              )
            ).data;
          }
          if (row.email && emailIsValid)
            await customersApi.addContact(
              created.id,
              {
                type: 'email',
                value: row.email.toLowerCase(),
                label: 'اصلی',
                isPrimary: !row.phone,
                version: created.version,
              },
              'defer',
            );
          imported += 1;
        } catch (error) {
          if (error instanceof CustomersApiError && error.status === 401)
            throw new Error(
              `نشست ورود منقضی شد؛ عملیات پس از ${imported.toLocaleString('fa-IR')} ثبت متوقف شد. دوباره وارد شوید و فایل ادامه را استفاده کنید.`,
            );
          failures.push(
            `ردیف ${rowNumber}: ${error instanceof Error ? error.message : 'ثبت ناموفق بود.'}`,
          );
        }
        if ((index + 1) % 10 === 0 || index === rows.length - 1)
          setImportProgress({ completed: index + 1, total: rows.length });
      }
      const incomplete =
        failures.length ||
        warnings.length ||
        accepted.length < importPreview.length;
      await load();
      showActionResult(
        'ورود گروهی مشتریان',
        incomplete
          ? 'همه اطلاعات ثبت نشد. پیش از ورود مجدد، نتیجه ردیف‌ها را بررسی کنید.'
          : 'همه مشتریان فایل ثبت شدند.',
        incomplete ? 'warning' : 'success',
      );
      setNotice(
        `${imported.toLocaleString('fa-IR')} مشتری وارد شد.${failures.length ? ` ${failures.length.toLocaleString('fa-IR')} ردیف خطا داشت: ${failures.slice(0, 3).join(' | ')}` : ''}${warnings.length ? ` ایمیل نامعتبر در ${warnings.length.toLocaleString('fa-IR')} ردیف نادیده گرفته شد.` : ''}`,
      );
    } catch (error) {
      showActionResult(
        'ورود گروهی مشتریان',
        'ورود متوقف شد. پیش از ادامه فهرست مشتریان را بررسی کنید.',
        'warning',
      );
      setNotice(
        error instanceof Error ? error.message : 'خواندن فایل XLSX ناموفق بود.',
      );
    } finally {
      setImporting(false);
      setImportPreview(null);
      setImportProgress(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="مشتریان B2c" />
      <section
        aria-label="شاخص‌های مشتریان"
        data-erp-metrics=""
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card className="border-blue-300/60 bg-gradient-to-br from-blue-500/20 via-blue-100/60 to-surface p-4 dark:via-blue-950/40">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-muted-foreground">
              تعداد کل مشتریان
            </p>
            <UserRound className="size-5 text-primary" />
          </div>
          <p className="mt-3 text-3xl font-black">
            {requestState === 'loading'
              ? '…'
              : requestState === 'ready'
                ? metrics.totalCustomers.toLocaleString('fa-IR')
                : 'در دسترس نیست'}
          </p>
        </Card>
        <Card className="border-cyan-300/60 bg-gradient-to-br from-cyan-500/20 via-cyan-100/60 to-surface p-4 dark:via-cyan-950/40">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-muted-foreground">
              تعداد کل مسافران
            </p>
            <UsersRound className="size-5 text-primary" />
          </div>
          <p className="mt-3 text-3xl font-black">
            {requestState === 'loading'
              ? '…'
              : requestState === 'ready'
                ? metrics.totalPassengers.toLocaleString('fa-IR')
                : 'در دسترس نیست'}
          </p>
        </Card>
        <Card className="border-emerald-300/60 bg-gradient-to-br from-emerald-500/20 via-emerald-100/60 to-surface p-4 dark:via-emerald-950/40">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-muted-foreground">
              مشتریان جدید سه ماه اخیر
            </p>
            <TrendingUp className="size-5 text-primary" />
          </div>
          <p className="mt-3 text-3xl font-black">
            {requestState === 'loading'
              ? '…'
              : requestState === 'ready'
                ? metrics.newCustomersLastThreeMonths.toLocaleString('fa-IR')
                : 'در دسترس نیست'}
          </p>
        </Card>
        <Card className="border-amber-300/60 bg-gradient-to-br from-amber-500/20 via-amber-100/60 to-surface p-4 dark:via-amber-950/40">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-muted-foreground">
              نرخ بازگشت مشتری
            </p>
            <ShoppingBag className="size-5 text-primary" />
          </div>
          <p className="mt-3 text-3xl font-black">
            {metrics.returningCustomerRate === null
              ? '—'
              : `${metrics.returningCustomerRate.toLocaleString('fa-IR')}٪`}
          </p>
        </Card>
      </section>
      <Card
        data-erp-actions=""
        className="flex flex-col gap-4 border-primary/25 bg-primary/[0.04] p-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={records.length === 0 || exporting}
            onClick={() => void exportFilteredCustomers()}
            size="lg"
            variant="outline"
          >
            <Download className="size-4" />
            {exporting ? 'در حال ساخت خروجی…' : 'خروجی Excel'}
          </Button>
          <Button
            onClick={() =>
              downloadLocalFile('دریافت قالب ورود مشتریان', () =>
                downloadCustomerXlsx('customer-import-template.xlsx', [
                  customerImportHeaders,
                ]),
              )
            }
            size="lg"
            variant="outline"
          >
            <Download className="size-4" />
            دانلود قالب ورود
          </Button>
          <Button
            disabled={importing}
            onClick={() => importInputRef.current?.click()}
            size="lg"
            type="button"
            variant="outline"
          >
            <Upload className="size-4" />
            {importing && importProgress
              ? `در حال ورود ${importProgress.completed.toLocaleString('fa-IR')} از ${importProgress.total.toLocaleString('fa-IR')}`
              : importing
                ? 'در حال آماده‌سازی…'
                : 'ورود از Excel'}
          </Button>
          <input
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            disabled={importing}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void importCustomers(file);
              event.currentTarget.value = '';
            }}
            ref={importInputRef}
            tabIndex={-1}
            type="file"
          />
          <Button onClick={() => void open('create')} size="lg">
            <Plus className="size-4" />
            بازکردن فرم ثبت
          </Button>
        </div>
      </Card>
      {notice ? <Alert description={notice} title="نتیجه عملیات" /> : null}
      {importPreview ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !importing) setImportPreview(null);
          }}
        >
          <DialogContent className="start-auto left-1/2 max-h-[85vh] max-w-3xl overflow-y-auto p-6">
            <DialogTitle>پیش‌نمایش ورود مشتریان</DialogTitle>
            <DialogDescription>
              قالب {CUSTOMER_IMPORT_TEMPLATE_VERSION}؛{' '}
              {importPreview.length.toLocaleString('fa-IR')} ردیف؛{' '}
              {importPreview
                .filter((item) => !item.errors.length)
                .length.toLocaleString('fa-IR')}{' '}
              ردیف معتبر.{' '}
              {importing
                ? 'ثبت ردیف‌های تأییدشده در جریان است.'
                : 'پیش‌نمایش به‌تنهایی هیچ رکوردی ثبت نمی‌کند.'}{' '}
              ردیف‌های خطادار ارسال نمی‌شوند.
            </DialogDescription>
            <p className="text-sm text-muted-foreground">
              تکراری‌های موجود در پایگاه داده هنگام ثبت توسط سرور رد می‌شوند.
              ثبت تماس و شخص چند مرحله دارد؛ در شکست شبکه، گزارش را بررسی کنید و
              کل فایل را بی‌بررسی تکرار نکنید.
            </p>
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th>ردیف</th>
                    <th>نام</th>
                    <th>نتیجه اعتبارسنجی</th>
                  </tr>
                </thead>
                <tbody>
                  {importPreview.map((item) => (
                    <tr key={item.rowNumber} className="border-t">
                      <td className="p-2">{item.rowNumber}</td>
                      <td>{item.row.name}</td>
                      <td>{item.errors.join('؛ ') || 'آماده ثبت'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <Button
                disabled={
                  importing ||
                  !importPreview.some((item) => !item.errors.length)
                }
                onClick={() => void commitCustomerImport()}
              >
                تأیید و ثبت ردیف‌های معتبر
              </Button>
              <Button
                disabled={importing}
                variant="outline"
                onClick={() => setImportPreview(null)}
              >
                انصراف
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      <FilterBar className="grid sm:grid-cols-2 lg:grid-cols-4">
        <FormField label="شعبه مجاز">
          <Select
            disabled={branchNamesState === 'loading'}
            value={branchId}
            onValueChange={(value) => {
              setBranchId(value);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="فیلتر شعبه مجاز">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه شعب مجاز</SelectItem>
              {branchOptions.map((branch) => (
                <SelectItem
                  key={branch.id}
                  value={branch.id}
                  disabled={branch.unavailable}
                >
                  {branch.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {branchNamesState === 'loading' ? (
            <p role="status" className="text-xs text-muted-foreground">
              در حال دریافت نام شعب…
            </p>
          ) : branchNamesState === 'error' ||
            branchOptions.some((branch) => branch.unavailable) ? (
            <div
              role="status"
              className="flex items-center gap-2 text-xs text-muted-foreground"
            >
              نام شعبه در دسترس نیست.
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setBranchNamesState('loading');
                  setBranchNamesAttempt((attempt) => attempt + 1);
                }}
              >
                تلاش مجدد
              </Button>
            </div>
          ) : null}
        </FormField>
        <FormField id="customer-search-live" label="جست‌وجو">
          <div className="relative">
            <Search className="absolute end-3 top-3.5 size-4 text-muted-foreground" />
            <Input
              className="pe-10"
              id="customer-search-live"
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="نام یا تماس ماسک‌شده"
              value={search}
            />
          </div>
        </FormField>
        <PhoneFilterToggle
          active={
            [
              acquaintanceMethodId !== 'all',
              createdFrom,
              createdTo,
              sortBy !== 'updatedAt',
              sortDirection !== 'desc',
            ].filter(Boolean).length
          }
        />
        <FormField label="نحوه آشنایی">
          <Select
            onValueChange={(value) => {
              setAcquaintanceMethodId(value);
              setPage(1);
            }}
            value={acquaintanceMethodId}
          >
            <SelectTrigger aria-label="فیلتر نحوه آشنایی">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه روش‌ها</SelectItem>
              {acquaintanceMethods.map((record) => (
                <SelectItem key={record.id} value={record.id}>
                  {record.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <CustomerDateField
          id="customer-created-from"
          label="ایجاد از تاریخ"
          mode={calendarMode}
          onModeChange={setCalendarMode}
          onChange={(value) => {
            setCreatedFrom(value);
            setPage(1);
          }}
          value={createdFrom}
        />
        <CustomerDateField
          id="customer-created-to"
          label="ایجاد تا تاریخ"
          mode={calendarMode}
          onModeChange={setCalendarMode}
          onChange={(value) => {
            setCreatedTo(value);
            setPage(1);
          }}
          value={createdTo}
        />
        <FormField label="مرتب‌سازی">
          <Select
            onValueChange={(value) =>
              setSortBy(value as CustomerListQuery['sortBy'])
            }
            value={sortBy}
          >
            <SelectTrigger aria-label="مرتب‌سازی">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updatedAt">آخرین تغییر</SelectItem>
              <SelectItem value="createdAt">تاریخ ایجاد</SelectItem>
              <SelectItem value="displayName">نام نمایشی</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="جهت مرتب‌سازی">
          <Select
            onValueChange={(value) => {
              setSortDirection(value as CustomerListQuery['sortDirection']);
              setPage(1);
            }}
            value={sortDirection}
          >
            <SelectTrigger aria-label="جهت مرتب‌سازی">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="desc">نزولی</SelectItem>
              <SelectItem value="asc">صعودی</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      </FilterBar>
      {requestState === 'loading' ? (
        <Card className="space-y-3 p-4">
          {[1, 2, 3].map((item) => (
            <Skeleton className="h-16 w-full" key={item} />
          ))}
        </Card>
      ) : requestState === 'unauthorized' ? (
        <ErrorState
          action={
            <Button asChild size="sm">
              <a href="/login?next=%2Fcustomers">ورود دوباره</a>
            </Button>
          }
          description="نشست معتبر نیست؛ دوباره وارد شوید."
          title="نیاز به ورود دوباره"
        />
      ) : requestState === 'forbidden' ? (
        <EmptyState
          description="مجوز customers.read برای مشاهده لازم است."
          icon={Ban}
          title="دسترسی مشتریان وجود ندارد"
        />
      ) : requestState === 'error' ? (
        <ErrorState
          action={
            <Button onClick={() => void load()} size="sm" variant="outline">
              <RefreshCw className="size-4" />
              تلاش دوباره
            </Button>
          }
          description="Session یا اتصال Backend را بررسی کنید."
          title="دریافت مشتریان ناموفق بود"
        />
      ) : records.length === 0 ? (
        <EmptyState
          action={
            <Button onClick={() => void open('create')} size="sm">
              ایجاد مشتری
            </Button>
          }
          description="با فیلتر فعلی رکوردی پیدا نشد."
          icon={UsersRound}
          title="فهرست خالی است"
        />
      ) : (
        <Card className="overflow-x-auto">
          <table
            className="w-full min-w-[64rem] text-sm"
            data-phone-records="customers"
          >
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="p-4 text-start">مشتری یا مسافر</th>
                <th className="p-4 text-start">شماره تماس</th>
                <th className="p-4 text-start">وضعیت و نقش</th>
                <th className="p-4 text-start">رضایت</th>
                <th className="p-4 text-start">آخرین تغییر</th>
                <th className="p-4 text-start">عملیات</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr className="border-t border-border" key={record.id}>
                  <td className="p-4">
                    <button
                      aria-label={`بازکردن پرونده ۳۶۰ ${customerRoleLabel(record.roles)} ${record.displayName}`}
                      className="group flex items-center gap-3 rounded-xl text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      onClick={() => void open('view', record.id)}
                      type="button"
                    >
                      <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                        <UserRound className="size-5" />
                      </span>
                      <div>
                        <p className="font-bold text-primary group-hover:underline">
                          {record.displayName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          بازکردن پرونده ۳۶۰ {customerRoleLabel(record.roles)}
                        </p>
                      </div>
                    </button>
                  </td>
                  <td className="p-4">
                    <span
                      className="hidden"
                      data-phone-label=""
                      aria-hidden="true"
                    >
                      شماره تماس
                    </span>
                    {record.maskedPrimaryContact ? (
                      <Button
                        aria-label={
                          revealedListContact?.customerId === record.id
                            ? `پنهان‌کردن شماره ${record.displayName}`
                            : `نمایش شماره کامل ${record.displayName}`
                        }
                        className="h-auto max-w-full gap-2 px-2 py-1 font-mono"
                        disabled={revealingListContactId === record.id}
                        onClick={() => void revealListPrimaryContact(record)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <Phone aria-hidden="true" className="size-4 shrink-0" />
                        <span className="truncate" dir="ltr">
                          {revealingListContactId === record.id
                            ? 'در حال دریافت…'
                            : revealedListContact?.customerId === record.id
                              ? revealedListContact.value
                              : record.maskedPrimaryContact}
                        </span>
                      </Button>
                    ) : (
                      <span className="text-muted-foreground">بدون تماس</span>
                    )}
                  </td>
                  <td className="p-4">
                    <span
                      className="hidden"
                      data-phone-label=""
                      aria-hidden="true"
                    >
                      وضعیت و نقش
                    </span>
                    <Badge className="me-1">
                      {record.status === 'active' ? 'فعال' : 'غیرفعال'}
                    </Badge>
                    {record.roles.map((item) => (
                      <Badge className="me-1" key={item}>
                        {item === 'customer'
                          ? 'مشتری'
                          : record.organizationId
                            ? 'مسافر سازمانی'
                            : 'مسافر شخصی'}
                      </Badge>
                    ))}
                  </td>
                  <td className="p-4">
                    <span
                      className="hidden"
                      data-phone-label=""
                      aria-hidden="true"
                    >
                      رضایت
                    </span>
                    <Badge>
                      {record.currentConsentStatus === 'granted'
                        ? 'ثبت‌شده'
                        : record.currentConsentStatus === 'revoked'
                          ? 'لغوشده'
                          : 'ثبت‌نشده'}
                    </Badge>
                  </td>
                  <td className="p-4">
                    <span
                      className="hidden"
                      data-phone-label=""
                      aria-hidden="true"
                    >
                      آخرین تغییر
                    </span>
                    {formatCustomerDate(record.updatedAt, calendarMode)}
                  </td>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      <Button
                        aria-label={`مشاهده پرونده ۳۶۰ ${record.displayName}`}
                        onClick={() => void open('view', record.id)}
                        size="icon"
                        variant="outline"
                      >
                        <Eye className="size-4" />
                      </Button>
                      <Button
                        aria-label={`ویرایش پرونده ${record.displayName}`}
                        onClick={() => void open('edit', record.id)}
                        size="icon"
                        variant="outline"
                      >
                        <FilePenLine className="size-4" />
                      </Button>
                      <ConfirmDialog
                        description="این تغییر با دلیل استاندارد، زمان UTC و Actor در Audit ثبت می‌شود."
                        onConfirm={() => void toggle(record)}
                        title={
                          record.status === 'active'
                            ? 'غیرفعال‌سازی پرونده شخص'
                            : 'فعال‌سازی پرونده شخص'
                        }
                        trigger={
                          <Button
                            size="icon"
                            variant="outline"
                            title={
                              record.status === 'active'
                                ? 'غیرفعال‌سازی'
                                : 'فعال‌سازی'
                            }
                            aria-label={`${record.status === 'active' ? 'غیرفعال‌سازی' : 'فعال‌سازی'} پرونده ${record.displayName}`}
                          >
                            {record.status === 'active' ? (
                              <Ban className="size-4" />
                            ) : (
                              <CircleCheck className="size-4" />
                            )}
                          </Button>
                        }
                      />
                      <ConfirmDialog
                        destructive
                        title="حذف دائمی پرونده"
                        description={`پرونده «${record.displayName}»${record.customerCode ? ` با کد مشتری ${record.customerCode}` : ''} و اطلاعات ثبت‌شده در آن برای همیشه حذف می‌شود. از حذف این پرونده مطمئن هستید؟`}
                        onConfirm={() => void remove(record)}
                        trigger={
                          <Button
                            permission="customers.delete"
                            aria-label={`حذف دائمی پرونده ${record.displayName}`}
                            size="icon"
                            variant="destructive"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        }
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          صفحه {page.toLocaleString('fa-IR')} از{' '}
          {Math.max(1, Math.ceil(total / pageSize)).toLocaleString('fa-IR')} ·{' '}
          {total.toLocaleString('fa-IR')} نفر ·{' '}
          {pageSize.toLocaleString('fa-IR')} نفر در هر صفحه
        </p>
        <div className="flex gap-2">
          <Button
            disabled={page === 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            size="sm"
            variant="outline"
          >
            قبلی
          </Button>
          <Button
            disabled={page * pageSize >= total}
            onClick={() => setPage((value) => value + 1)}
            size="sm"
            variant="outline"
          >
            بعدی
          </Button>
        </div>
      </div>
      {formMode && (formMode === 'create' || selected) ? (
        <CustomerDrawer
          activeTab={activeTab}
          calendarMode={calendarMode}
          key={`${formMode}-${selected?.id ?? 'new'}-${selected?.version ?? 0}`}
          mode={formMode}
          onClose={() => {
            setFormMode(null);
            setSelectedId(null);
            setSelected(undefined);
            setActiveTab('overview');
          }}
          onCalendarModeChange={setCalendarMode}
          onSaved={refreshAfter}
          onTabChange={setActiveTab}
          {...(selected ? { customer: selected } : {})}
        />
      ) : formMode ? (
        <Dialog open>
          <DialogContent className="start-auto left-1/2 max-w-[60rem] overflow-hidden p-6">
            <DialogTitle>در حال دریافت اطلاعات مشتری</DialogTitle>
            <DialogDescription>
              اطلاعات مجاز Customer 360 در حال بارگذاری است.
            </DialogDescription>
            <div
              aria-label="در حال دریافت Customer 360"
              className="mt-5 space-y-3"
            >
              <Skeleton className="h-8 w-1/3" />
              <Skeleton className="h-40 w-full" />
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
