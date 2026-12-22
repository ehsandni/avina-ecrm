import type { WorkbenchRequestItemV1 } from '@nora/contracts';

export function requestPersonLabel(
  row: WorkbenchRequestItemV1,
  role: 'sender' | 'recipient',
) {
  const name = role === 'sender' ? row.senderName : row.recipientName;
  const title = role === 'sender' ? row.senderJobTitle : row.recipientJobTitle;
  if (!name)
    return role === 'sender' ? 'ثبت‌کننده' : row.destinationUnit || 'واحد مقصد';
  return [title, name].filter(Boolean).join(' ');
}
