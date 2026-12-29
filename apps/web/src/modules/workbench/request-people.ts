import type { WorkbenchRequestItemV1 } from '@nora/contracts';

export function requestPersonLabel(
  row: WorkbenchRequestItemV1,
  role: 'sender' | 'recipient',
) {
  const name = role === 'sender' ? row.senderName : row.recipientName;
  const title = role === 'sender' ? row.senderJobTitle : row.recipientJobTitle;
  if (!name)
    return role === 'sender' ? 'ثبت‌کننده' : row.destinationUnit || 'واحد مقصد';
  const position = title?.replace(
    /^(مدیر|کارشناس|سرپرست|معاون)\s+[^/]+\s*\/\s*/,
    '$1 ',
  );
  return [position, name].filter(Boolean).join(' ');
}
