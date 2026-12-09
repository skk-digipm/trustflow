export type DemoBalance = {
  id: string;
  accountId: string;
  instrumentId?: string;
  kind: 'deposit' | 'credit-card';
  currency: 'INR';
  ledgerBalance: number;
  availableBalance: number;
  reservedAmount: number;
  creditLimit?: number;
  lastUpdatedAt: string;
};

export function seedDemoBalances(accountId: string, instruments: Array<Record<string, any>>, now = new Date().toISOString()): DemoBalance[] {
  const rows: DemoBalance[] = [{ id: 'BAL-' + accountId, accountId, kind: 'deposit', currency: 'INR', ledgerBalance: 250_000, availableBalance: 250_000, reservedAmount: 0, lastUpdatedAt: now }];
  for (const instrument of instruments.filter((item) => item.type === 'Credit card')) {
    const creditLimit = Number(instrument.creditLimit) || 100_000;
    const ledgerBalance = Number(instrument.outstanding) || 18_000;
    rows.push({ id: 'BAL-' + String(instrument.id), accountId, instrumentId: String(instrument.id), kind: 'credit-card', currency: 'INR', ledgerBalance, availableBalance: Math.max(0, creditLimit - ledgerBalance), reservedAmount: 0, creditLimit, lastUpdatedAt: now });
  }
  return rows;
}

/** Update only fictional demo balances. Pending TP requests reserve funds; only approval settles them. */
export function applyDemoBalanceEffect(state: any, transaction: Record<string, any>, action: 'hold' | 'settle' | 'release') {
  const amount = Number(transaction.amount) || 0;
  if (amount <= 0 || transaction.balanceEffectApplied) return;
  const balances = state.balances as DemoBalance[];
  const incoming = transaction.direction === 'credit';
  if (transaction.paymentType === 'Credit-card repayment') {
    const deposit = balances.find((row) => row.kind === 'deposit' && row.accountId === transaction.accountId);
    const repaymentCard = balances.find((row) => row.kind === 'credit-card');
    if (!deposit || !repaymentCard) return;
    if (action === 'hold') {
      deposit.reservedAmount += amount;
      deposit.availableBalance = Math.max(0, deposit.ledgerBalance - deposit.reservedAmount);
      transaction.balanceEffect = 'Held';
    } else if (action === 'settle') {
      deposit.ledgerBalance = Math.max(0, deposit.ledgerBalance - amount);
      if (transaction.balanceEffect === 'Held') deposit.reservedAmount = Math.max(0, deposit.reservedAmount - amount);
      repaymentCard.ledgerBalance = Math.max(0, repaymentCard.ledgerBalance - amount);
      deposit.availableBalance = Math.max(0, deposit.ledgerBalance - deposit.reservedAmount);
      repaymentCard.availableBalance = Math.max(0, Number(repaymentCard.creditLimit || 0) - repaymentCard.ledgerBalance - repaymentCard.reservedAmount);
      transaction.balanceEffect = 'Credit-card repayment posted';
      transaction.balanceEffectApplied = true;
    } else {
      if (transaction.balanceEffect === 'Held') deposit.reservedAmount = Math.max(0, deposit.reservedAmount - amount);
      deposit.availableBalance = Math.max(0, deposit.ledgerBalance - deposit.reservedAmount);
      transaction.balanceEffect = 'No balance change';
      transaction.balanceEffectApplied = true;
    }
    deposit.lastUpdatedAt = repaymentCard.lastUpdatedAt = new Date().toISOString();
    return;
  }
  const card = transaction.paymentType === 'Debit card' || transaction.paymentType === 'Credit card';
  let balance = card && transaction.paymentType === 'Credit card'
    ? balances.find((row) => row.kind === 'credit-card' && (!transaction.instrumentId || row.instrumentId === transaction.instrumentId))
    : balances.find((row) => row.kind === 'deposit' && row.accountId === transaction.accountId);
  if (!balance) return;
  if (action === 'hold') {
    if (incoming || (balance.kind === 'credit-card' && (balance.availableBalance ?? 0) < amount)) return;
    balance.reservedAmount += amount;
    balance.availableBalance = balance.kind === 'credit-card'
      ? Math.max(0, Number(balance.creditLimit || 0) - balance.ledgerBalance - balance.reservedAmount)
      : balance.ledgerBalance - balance.reservedAmount;
    transaction.balanceEffect = 'Held';
  } else if (action === 'settle') {
    if (incoming) balance.ledgerBalance += amount;
    else if (balance.kind === 'credit-card') balance.ledgerBalance += amount;
    else balance.ledgerBalance -= amount;
    balance.reservedAmount = Math.max(0, balance.reservedAmount - (action === 'settle' && transaction.balanceEffect === 'Held' ? amount : 0));
    balance.availableBalance = balance.kind === 'credit-card'
      ? Math.max(0, Number(balance.creditLimit || 0) - balance.ledgerBalance - balance.reservedAmount)
      : balance.ledgerBalance - balance.reservedAmount;
    transaction.balanceEffect = incoming ? 'Credited' : balance.kind === 'credit-card' ? 'Card spend posted' : 'Debited';
    transaction.balanceEffectApplied = true;
  } else {
    if (transaction.balanceEffect === 'Held') balance.reservedAmount = Math.max(0, balance.reservedAmount - amount);
    balance.availableBalance = balance.kind === 'credit-card'
      ? Math.max(0, Number(balance.creditLimit || 0) - balance.ledgerBalance - balance.reservedAmount)
      : balance.ledgerBalance - balance.reservedAmount;
    transaction.balanceEffect = 'No balance change';
    transaction.balanceEffectApplied = true;
  }
  balance.lastUpdatedAt = new Date().toISOString();
}
