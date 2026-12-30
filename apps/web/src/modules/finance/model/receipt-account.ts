import type {
  FinanceInboxItemV1,
  FinanceSettlementAccountV1,
} from '@nora/contracts';

export function initialReceiptAccount(
  item: FinanceInboxItemV1,
  accounts: readonly FinanceSettlementAccountV1[],
) {
  const eligible = accounts.filter(
    (account) =>
      account.isActive &&
      account.branchId === item.branchReference &&
      account.currencyCode === item.amount?.currencyCode,
  );
  return item.destinationAccountId
    ? (eligible.find((account) => account.id === item.destinationAccountId)
        ?.id ?? '')
    : '';
}

export function receiptAccountLabel(
  account: Pick<
    FinanceSettlementAccountV1,
    'title' | 'bankName' | 'maskedIdentifier'
  >,
) {
  return [
    ...new Set(
      [account.title, account.bankName, account.maskedIdentifier]
        .map((value) => value?.trim())
        .filter(Boolean),
    ),
  ].join(' · ');
}
export function declaredReceiptAccountLabel(
  item: FinanceInboxItemV1,
  accounts: readonly FinanceSettlementAccountV1[],
) {
  const account = accounts.find(
    (candidate) =>
      candidate.id === item.destinationAccountId &&
      candidate.branchId === item.branchReference,
  );
  return account
    ? receiptAccountLabel(account)
    : item.destinationAccountTitle?.trim() || 'حساب ثبت‌شده در پرداخت';
}

/** The receipt name is the contract's customer snapshot, not an accounting detail. */
export function receiptReviewMessage(item: FinanceInboxItemV1) {
  if (!item.receiptContext?.contractCancelled) return null;
  if (item.status === 'RECEIPT_VOIDED')
    return 'قرارداد لغو و دریافت باطل شده است. این ردیف برای سابقه نگهداری می‌شود.';
  if (item.status === 'RECEIPT_CONFIRMED')
    return 'قرارداد لغو شده ولی دریافت همچنان تأییدشده است. واریز را با گردش بانک یا صندوق تطبیق دهید. اگر پولی دریافت نشده، پیش‌نمایش ابطال را بررسی کنید. برای وجه واقعی، وضعیت تسویه یا استرداد را پیگیری کنید.';
  return 'قرارداد لغو شده است. امکان تأیید این درخواست دریافت وجود ندارد.';
}
