/** A server-owned snapshot read under the Workbench approval lock. All amounts are whole rials. */
export interface EmployeeAdvancePaymentRequestV1 {
  requestId: string;
  trackingNumber: string;
  employeeId: string;
  requesterUserId: string;
  companyId: string;
  branchId: string;
  branchName: string;
  organizationUnitId: string;
  requestedAmount: string;
  approvedAmount: string;
  currencyCode: 'IRR';
  description?: string | null;
  requestedAt: string;
  approvedAt: string;
  approvedByUserId: string;
  approvedByName: string;
  status: 'APPROVED';
  sourceVersion: number;
  deliveryKey: string;
  idempotencyKey: string;
}

export type EmployeeAdvancePaymentStatusV1 =
  'PENDING_PAYMENT' | 'PAID' | 'PAYMENT_FAILED' | 'REVERSED';

export interface EmployeeAdvanceOwnStatusV1 {
  requestId: string;
  approvedAmount: string;
  currencyCode: 'IRR';
  paymentStatus: EmployeeAdvancePaymentStatusV1;
  /** Existing Finance workflow status, including REJECTED and CORRECTION_REQUIRED. */
  workflowStatus: string;
  /** Amount of this transfer or the original transfer on reversal. */
  paidAmount: string;
  /** Value remaining paid across all transfers and reversals. */
  cumulativePaidAmount: string;
  paidAt?: string;
  reversedAt?: string;
  version: number;
}

/** Internal delivery only. Classify transfers by eventType, including partial payments. */
export interface EmployeeAdvancePaymentResultV1 extends EmployeeAdvanceOwnStatusV1 {
  eventId: string;
  eventType:
    | 'finance.employee-advance.payment-completed.v1'
    | 'finance.employee-advance.payment-failed.v1'
    | 'finance.employee-advance.payment-reversed.v1'
    | 'finance.employee-advance.status-changed.v1';
  financeRequestId: string;
  paymentId?: string;
  employeeId: string;
  requesterUserId: string;
  companyId: string;
  branchId: string;
  paymentReference?: string;
  paidByUserId?: string;
  reversalReason?: string;
}

export interface EmployeeAdvanceScopeV1 {
  companyId: string;
  branchId: string;
  employeeId: string;
}

export interface EmployeeAdvanceMonthlyTotalV1 extends EmployeeAdvanceScopeV1 {
  /** Jalali YYYY-MM in Asia/Tehran. */
  period: string;
  currencyCode: 'IRR';
  paidAmount: string;
  /** Reversals recorded this month, even if the transfer belonged to an earlier month. */
  reversedAmount: string;
  netAmount: string;
}
