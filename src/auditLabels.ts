const eventLabels: Record<string, string> = {
  TP_INVITATION_CREATED_PRIMARY: 'TP Invitation Sent · Primary',
  TP_INVITATION_SENT_PRIMARY: 'TP Invitation Sent · Primary',
  TP_INVITATION_CREATED_ALTERNATE: 'TP Invitation Sent · Alternate',
  TP_INVITATION_SENT_ALTERNATE: 'TP Invitation Sent · Alternate',
  TP_INVITATION_ACCEPTED_PRIMARY: 'TP Invitation Accepted · Primary',
  TP_INVITATION_ACCEPTED_ALTERNATE: 'TP Invitation Accepted · Alternate',
  TP_INVITATION_DECLINED: 'TP Invitation Declined',
  TP_INVITATION_REMOVED: 'TP Invitation Removed',
  TPM_COOLING_STARTED_AFTER_PRIMARY_ACCEPTANCE: 'TPM Cooling Period Started',
  TPM_ACTIVATION_COOLING_STARTED: 'TPM Cooling Period Started',
  TP_COOLING_STARTED_ALTERNATE: 'TP Alternate Cooling Period Started',
  TP_COOLING_COMPLETED_PRIMARY: 'TP Primary Cooling Period Completed',
  TP_COOLING_COMPLETED_ALTERNATE: 'TP Alternate Cooling Period Completed',
  TP_ALTERNATE_ACTIVATION_GUIDANCE_SENT: 'TP Alternate Activation Guidance Sent',
  TPM_PRIMARY_PROMOTED_AFTER_PERSONAL_COOLING: 'TP Alternate Promoted to Primary',
  TPM_COOLING_COMPLETED: 'TPM Cooling Period Completed',
  TPM_ACTIVATION_GUIDANCE_SENT: 'TPM Activation Guidance Sent',
  TPM_ACTIVATION_GUIDANCE_VIEWED: 'TPM Activation Guidance Viewed',
  TPM_ACTIVATED_AFTER_COOLING: 'TPM Activated',
  TPM_ACTIVATED: 'TPM Activated',
  TPM_REACTIVATED_AFTER_COOLING: 'TPM Reactivated After Cooling',
  TPM_DEACTIVATED: 'TPM Switched Off',
  TPM_SWITCHED_OFF: 'TPM Switched Off',
  TP_PAYMENT_NOTIFICATION_GENERATED: 'TP Payment Notification Sent',
  TP_PAYMENT_NOTIFICATION_SENT: 'TP Payment Notification Sent',
  TP_APPROVAL_REQUESTED: 'TP Approval Requested',
  TP_APPROVED: 'TP Approved',
  TP_REJECTED: 'TP Rejected',
  TP_APPROVAL_EXPIRED: 'TP Approval Expired',
  TP_APPROVAL_CANCELLED_TPM_DISABLED: 'TP Approval Cancelled · TPM Switched Off',
  TRANSACTION_HELD_FOR_TP: 'Transaction Held for TP',
};

export function auditEventTone(event: string): 'success' | 'danger' | 'info' | 'warning' {
  const name = String(event || '').toUpperCase();
  if (/(REJECTED|EXPIRED|CANCELLED|DECLINED|BLOCKED|STOP_SWITCH_ACTIVATED)/.test(name)) return 'danger';
  if (/(INVITATION_CREATED|INVITATION_SENT|NOTIFICATION|GUIDANCE)/.test(name)) return 'info';
  if (/(COOLING_STARTED|PENDING|REQUESTED|HELD)/.test(name)) return 'warning';
  if (/(APPROVED|ACCEPTED|COOLING_COMPLETED|TPM_ACTIVATED|REACTIVATED|TPM_PRIMARY_PROMOTED|STOP_SWITCH_DEACTIVATED|INCOMING_CREDIT_POSTED)/.test(name)) return 'success';
  if (/(THRESHOLD|CHANNEL|DETAILS_UPDATED)/.test(name)) return 'info';
  return 'warning';
}

export function auditEventLabel(event: string): string | null {
  const key = String(event || '').toUpperCase();
  // Historical data recorded both variants for the same primary acceptance.
  if (key === 'TPM_PRIMARY_ACCEPTED') return null;
  if (eventLabels[key]) return eventLabels[key];
  return key.replaceAll('_', ' ').toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .replace(/\bTpm\b/g, 'TPM')
    .replace(/\bTp\b/g, 'TP');
}

export function prepareAuditEvents(rows: any[]): any[] {
  return rows.flatMap((row) => {
    const label = auditEventLabel(String(row?.event || 'Audit event'));
    return label ? [{ ...row, label }] : [];
  });
}
