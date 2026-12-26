import { previewPerformance } from './performance-preview';
import type { WorkbenchPerformanceResponseV1 } from '@nora/contracts';

export function workbenchPreviewEnabled() {
  if (
    process.env.NODE_ENV !== 'development' ||
    typeof window === 'undefined' ||
    location.hostname !== 'localhost' ||
    location.pathname !== '/workbench'
  )
    return false;
  const flag = new URLSearchParams(location.search).get('previewWorkbench');
  if (flag === '0') sessionStorage.removeItem('workbench-preview');
  if (flag === '1') sessionStorage.setItem('workbench-preview', '1');
  return sessionStorage.getItem('workbench-preview') === '1';
}

const branchId = '95eba6cc-2a74-4585-b573-c294901bf04a';
const userId = 'd57fd1c0-8ba3-4403-a12c-9da5ef5fc8ca';
const contact = {
  id: 'sample-colleague',
  displayName: 'سارا احمدی (نمونه)',
  username: 'sample.sara',
};
const owner = { id: userId, displayName: 'مدیر محلی', username: 'local-admin' };
const stamp = (hours = 0) =>
  new Date(Date.now() + hours * 3600000).toISOString();
const message = (body: string, i: number, own = false) => ({
  id: 'sample-message-' + i,
  conversationId: 'sample-direct',
  sender: own ? owner : contact,
  body,
  attachments: [],
  forwardedFrom: null,
  createdAt: stamp(-2 + i / 10),
  reactions: i === 2 ? [{ emoji: '👍', count: 1, userIds: [userId] }] : [],
});
const messages = [
  message(
    'سلام، برنامه سفر استانبول و جزئیات هتل آماده شد. لطفاً زمان جلسه بررسی را تأیید کنید.',
    0,
  ),
  message('سلام، ممنون. جلسه را برای ساعت ۱۱ تنظیم می‌کنم.', 1, true),
  message(
    'فهرست مسافران هم تکمیل شده و برای بررسی در اختیار تیم رزرواسیون قرار گرفته است.',
    2,
  ),
  message('نتیجه بررسی را تا پایان امروز اعلام می‌کنم.', 3, true),
  message('ممنون، منتظر نتیجه هستیم.', 4),
];
const conversations = [
  {
    id: 'sample-direct',
    type: 'DIRECT',
    title: contact.displayName,
    branchId,
    participants: [
      { ...owner, role: 'OWNER' },
      { ...contact, role: 'MEMBER' },
    ],
    lastMessage: messages[4],
    unreadCount: 3,
    createdAt: stamp(-48),
    updatedAt: stamp(-1),
  },
  {
    id: 'sample-group',
    type: 'GROUP',
    title: 'هماهنگی فروش و رزرواسیون (نمونه)',
    branchId,
    participants: [
      { ...owner, role: 'OWNER' },
      { ...contact, role: 'MEMBER' },
    ],
    lastMessage: {
      ...messages[0],
      conversationId: 'sample-group',
      body: 'پکیج‌های جدید هفته آماده بررسی هستند.',
    },
    unreadCount: 1,
    createdAt: stamp(-72),
    updatedAt: stamp(-3),
  },
];
const requests = [
  'مرخصی روزانه',
  'بررسی مدارک قرارداد استانبول',
  'مأموریت بازدید هتل',
  'پیگیری تسویه قرارداد',
  'مرخصی ساعتی',
].map((subject, i) => ({
  id: 'sample-request-' + i,
  trackingNumber: 'WB-DEMO-00' + (i + 1),
  subject,
  description: 'درخواست نمونه برای بررسی ظاهر جزئیات و گردش تأیید میزکار.',
  branchId,
  destinationUnit: i === 3 ? 'مالی' : 'منابع انسانی',
  status: ['NEW', 'IN_PROGRESS', 'APPROVED', 'CLOSED', 'REJECTED'][i],
  priority: i === 1 ? 'فوری' : 'عادی',
  nextActionAt: stamp(i + 2),
  updatedAt: stamp(-i - 1),
  direction: i % 2 ? 'incoming' : 'outgoing',
  senderName: i % 2 ? contact.displayName : owner.displayName,
  recipientName: i % 2 ? owner.displayName : 'مدیر منابع انسانی (نمونه)',
  senderJobTitle: 'کارشناس فروش',
  recipientJobTitle: 'مدیر واحد',
  ...(i === 0 || i === 4
    ? {
        leave: {
          from: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
          to: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
          mode: i === 0 ? 'روزانه' : 'ساعتی',
          ...(i === 4 ? { startTime: '10:00', endTime: '12:00' } : {}),
          reason: 'پیگیری امور شخصی',
          substitute: 'سارا احمدی (نمونه)',
        },
        progress: {
          managerApproved: true,
          hrApproved: false,
          completed: false,
        },
      }
    : {}),
  recipientReview: i % 2 === 1,
  source: 'workbench',
  version: 1,
}));
// Incoming examples expose the existing leave and advance approval states.
requests.push(
  Object.assign({}, requests[0]!, {
    id: 'sample-incoming-leave',
    subject: 'درخواست مرخصی',
    direction: 'incoming',
    recipientReview: true,
    senderName: contact.displayName,
    recipientName: owner.displayName,
  }),
);
requests.push(
  Object.assign({}, requests[1]!, {
    id: 'sample-incoming-advance',
    subject: 'درخواست مساعده',
    direction: 'incoming',
    recipientReview: true,
    status: 'NEW',
    advanceAmountRial: '50000000',
    senderName: contact.displayName,
    recipientName: owner.displayName,
  }),
);
const notes = ['پیگیری قراردادهای امروز', 'کارهای هفته', 'یادداشت جلسه'].map(
  (title, i) => ({
    id: 'sample-note-' + i,
    title,
    body: 'جمع‌بندی جلسه و پیگیری موارد باز برای آماده‌سازی خدمات سفر.',
    folder: i ? 'کارها' : 'جلسات',
    tags: 'نمونه، پیگیری',
    items: [
      { text: 'بررسی مدارک', done: true },
      { text: 'هماهنگی با رزرواسیون', done: false },
    ],
    pinned: i === 0,
    reminderAt: stamp(2),
    version: 1,
    createdAt: stamp(-24),
    updatedAt: stamp(-1),
  }),
);

/** Read-only local fixtures use the same response contracts as the live panels. */
export async function workbenchPreviewResponse(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response | null> {
  if (!workbenchPreviewEnabled()) return null;
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    location.origin,
  );
  if (url.hostname !== 'localhost') return null;
  const path = url.pathname.replace('/api/v1', '');
  const supported =
    path.startsWith('/workbench/') ||
    path.startsWith('/messaging/') ||
    path.startsWith('/customer-affairs/workbench/');
  if (!supported) return null;
  const method = (init?.method ?? 'GET').toUpperCase();
  const respond = (data: unknown, status = 200) =>
    Response.json(data, { status });
  if (path === '/customer-affairs/workbench/request-options')
    return respond({
      data: {
        units: [
          {
            id: 'sample-unit',
            name: 'فروش',
            users: [{ ...contact, jobTitle: 'مدیر فروش' }],
          },
        ],
        substituteUsers: [contact],
      },
    });
  if (
    method === 'DELETE' &&
    path.startsWith('/customer-affairs/workbench/requests/sample-')
  ) {
    const index = requests.findIndex((row) => row.id === path.split('/').pop());
    if (index >= 0) requests.splice(index, 1);
    return respond({ data: { id: path.split('/').pop() } });
  }
  if (
    method === 'PATCH' &&
    path.startsWith('/customer-affairs/workbench/hr-requests/sample-')
  ) {
    const input = JSON.parse(String(init?.body));
    const row = requests.find((row) => row.id === path.split('/').pop());
    if (!row || row.version !== input.version)
      return respond({ message: 'نسخه درخواست تغییر کرده است.' }, 409);
    row.status = input.status;
    row.version++;
    return respond({ data: { id: row.id, status: row.status } });
  }
  if (method === 'POST' && path === '/customer-affairs/workbench/requests') {
    const input = JSON.parse(String(init?.body));
    const item = {
      ...requests[0]!,
      id: 'sample-request-' + crypto.randomUUID(),
      trackingNumber: 'WB-DEMO-NEW',
      subject: input.subject,
      description: input.description,
      status: 'NEW',
      direction: 'outgoing',
      recipientReview: false,
      senderName: owner.displayName,
      recipientName: contact.displayName,
      updatedAt: stamp(),
      version: 1,
    };
    delete item.leave;
    delete item.progress;
    requests.push(item);
    return respond(
      { data: { id: item.id, trackingNumber: item.trackingNumber } },
      201,
    );
  }
  if (method !== 'GET') {
    if (path.endsWith('/read')) return respond({ unreadCount: 0 });
    return respond({ message: 'پیش‌نمایش نمونه فقط برای مشاهده است.' }, 409);
  }
  if (path.startsWith('/workbench/performance')) {
    const original = await fetch(input, init);
    if (!original.ok) return original;
    return respond(
      previewPerformance(
        (await original.json()) as WorkbenchPerformanceResponseV1,
      ),
    );
  }
  if (path === '/workbench/profile')
    return respond({
      data: {
        displayName: 'مدیر محلی (نمونه)',
        email: 'local-admin@example.test',
        phone: '',
        photoDocumentId: null,
        updatedAt: stamp(),
      },
    });
  if (path === '/workbench/notes')
    return respond({ data: notes, folders: ['جلسات', 'کارها'] });
  if (path === '/workbench/activity')
    return respond({
      data: [
        {
          id: 'sample-activity',
          action: 'ثبت درخواست نمونه',
          entityType: 'WorkbenchRequest',
          entityId: 'sample-request-0',
          occurredAt: stamp(-1),
        },
      ],
    });
  if (path === '/workbench/procurement-follow-ups')
    return respond({ items: [] });
  if (path === '/workbench/calendar')
    return respond({
      data: [
        'جلسه بررسی قراردادها',
        'هماهنگی تیم رزرواسیون',
        'ارسال مدارک مسافران',
        'بررسی گزارش فروش',
      ].map((title, i) => ({
        id: 'sample-event-' + i,
        branchId,
        title,
        description: 'رویداد نمونه برای نمایش جزئیات برنامه و اولویت‌ها.',
        dueAt: stamp(i === 3 ? 24 : i + 1),
        status: i === 2 ? 'COMPLETED' : 'PLANNED',
        priority: i === 0 ? 'HIGH' : 'NORMAL',
        linkUrl: null,
        imageDocumentId: null,
        version: 1,
        createdAt: stamp(-24),
        updatedAt: stamp(),
      })),
      availableBranchIds: [branchId],
      sources: { customerAffairs: [] },
    });
  if (path === '/workbench/daily-packages/options')
    return respond({ data: [{ id: branchId, name: 'دفتر مرکزی' }] });
  if (path === '/workbench/daily-packages')
    return respond({
      data: [
        'استانبول · ۴ شب و ۵ روز',
        'دبی · ۳ شب و ۴ روز',
        'کیش · ۲ شب و ۳ روز',
      ].map((title, i) => ({
        id: 'sample-package-' + i,
        title,
        branchId,
        authorName: contact.displayName,
        createdAt: stamp(-i),
        scanStatus: 'CLEAN',
      })),
      meta: { page: 1, pageSize: 20, total: 3, totalPages: 1 },
    });
  if (path === '/customer-affairs/workbench/requests')
    return respond({ data: requests });
  if (path.includes('/own-count')) return respond({ total: requests.length });
  if (path === '/messaging/contacts')
    return respond({
      data: [
        {
          ...contact,
          branches: [{ id: branchId, name: 'دفتر مرکزی', code: 'HQ' }],
        },
      ],
      meta: { hasMore: false, limit: 50 },
    });
  if (path === '/messaging/conversations')
    return respond({ data: conversations });
  if (path.endsWith('/messages'))
    return respond({
      data: messages.map((row) => ({
        ...row,
        conversationId: path.includes('sample-group')
          ? 'sample-group'
          : 'sample-direct',
      })),
      meta: { nextCursor: null },
    });
  if (path.startsWith('/messaging/conversations/'))
    return respond({
      data:
        conversations.find((row) => path.endsWith(row.id)) ?? conversations[0],
    });
  if (path.startsWith('/workbench/daily-packages/') && path.endsWith('/file')) {
    const content =
      'BT /F1 22 Tf 60 730 Td (Sample travel package) Tj 0 -45 Td /F1 12 Tf (Istanbul - 4 nights / 5 days) Tj 0 -30 Td (Hotel - Flights - Transfers - Travel insurance) Tj 0 -30 Td (For local design preview only.) Tj ET';
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Length ' +
        content.length +
        ' >>\nstream\n' +
        content +
        '\nendstream',
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((value, i) => {
      offsets.push(pdf.length);
      pdf += i + 1 + ' 0 obj\n' + value + '\nendobj\n';
    });
    const xref = pdf.length;
    pdf +=
      'xref\n0 6\n0000000000 65535 f \n' +
      offsets
        .slice(1)
        .map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n')
        .join('') +
      'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' +
      xref +
      '\n%%EOF';
    return new Response(pdf, {
      headers: { 'Content-Type': 'application/pdf' },
    });
  }
  if (path.includes('/file'))
    return respond({ message: 'فایل پیوست نمونه است.' }, 404);
  return null;
}
