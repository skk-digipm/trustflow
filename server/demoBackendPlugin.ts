import { createServer, type Server } from 'node:http';
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

const HOST = '127.0.0.1';
const PORT = 4179;
const DATA_DIR = join(process.cwd(), 'server', 'data');
const DB_FILE = join(DATA_DIR, 'demo-database.json');
const USERS_FILE = join(DATA_DIR, 'demo-users.json');
const SESSIONS_FILE = join(DATA_DIR, 'demo-sessions.json');
const AUTH_SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const GUEST_SESSION_MS = 12 * 60 * 60 * 1000;
let activeDemoUserId: string | undefined;
const FILES = {
  customers: join(DATA_DIR, 'customers.json'), accounts: join(DATA_DIR, 'accounts.json'), cards: join(DATA_DIR, 'cards.json'),
  paymentMethods: join(DATA_DIR, 'payment-methods.json'), trustedPersons: join(DATA_DIR, 'trusted-persons.json'),
  relationships: join(DATA_DIR, 'relationships.json'), kyc: join(DATA_DIR, 'kyc-records.json'),
  controls: join(DATA_DIR, 'controls.json'), balances: join(DATA_DIR, 'balances.json'), demoSession: join(DATA_DIR, 'demo-session.json'),
  transactions: join(DATA_DIR, 'transactions.json'), approvals: join(DATA_DIR, 'approval-requests.json'),
};
const AUDIT_FILE = join(DATA_DIR, 'audit-log.ndjson');
const TRANSACTION_FILE = join(DATA_DIR, 'transaction-log.ndjson');
const DEMO_CARD_NUMBER = '0000 0000 0000 0000';
const SEED_ACCOUNT = { id: 'DEMO-ACCOUNT-001', accountNumber: 'DEMO-ACCT-0001' };
type DemoBalance = { id: string; accountId: string; instrumentId?: string; kind: 'deposit'|'credit-card'; currency: 'INR'; ledgerBalance: number; availableBalance: number; reservedAmount: number; creditLimit?: number; lastUpdatedAt: string };
function seedDemoBalances(accountId: string, instruments: Array<Record<string, any>>): DemoBalance[] {
  const now = new Date().toISOString();
  const rows: DemoBalance[] = [{ id: 'BAL-' + accountId, accountId, kind: 'deposit', currency: 'INR', ledgerBalance: 250000, availableBalance: 250000, reservedAmount: 0, lastUpdatedAt: now }];
  for (const item of instruments.filter((row) => row.type === 'Credit card')) { const limit = Number(item.creditLimit) || 100000, outstanding = Number(item.outstanding) || 18000; rows.push({ id: 'BAL-' + String(item.id), accountId, instrumentId: String(item.id), kind: 'credit-card', currency: 'INR', ledgerBalance: outstanding, availableBalance: Math.max(0, limit - outstanding), reservedAmount: 0, creditLimit: limit, lastUpdatedAt: now }); }
  return rows;
}
function applyDemoBalanceEffect(state: DemoState, transaction: Record<string, any>, action: 'hold'|'settle'|'release') {
  const amount = Number(transaction.amount) || 0;
  if (amount <= 0 || transaction.balanceEffectApplied) return;
  const incoming = transaction.direction === 'credit';
  if (transaction.paymentType === 'Credit-card repayment') {
    const deposit = state.balances.find((row) => row.kind === 'deposit' && row.accountId === transaction.accountId);
    const card = state.balances.find((row) => row.kind === 'credit-card');
    if (!deposit || !card) return;
    if (action === 'hold') {
      deposit.reservedAmount += amount;
      deposit.availableBalance = Math.max(0, deposit.ledgerBalance - deposit.reservedAmount);
      transaction.balanceEffect = 'Held';
    } else if (action === 'settle') {
      deposit.ledgerBalance = Math.max(0, deposit.ledgerBalance - amount);
      if (transaction.balanceEffect === 'Held') deposit.reservedAmount = Math.max(0, deposit.reservedAmount - amount);
      card.ledgerBalance = Math.max(0, card.ledgerBalance - amount);
      deposit.availableBalance = Math.max(0, deposit.ledgerBalance - deposit.reservedAmount);
      card.availableBalance = Math.max(0, Number(card.creditLimit || 0) - card.ledgerBalance - card.reservedAmount);
      transaction.balanceEffect = 'Credit-card repayment posted';
      transaction.balanceEffectApplied = true;
    } else {
      if (transaction.balanceEffect === 'Held') deposit.reservedAmount = Math.max(0, deposit.reservedAmount - amount);
      deposit.availableBalance = Math.max(0, deposit.ledgerBalance - deposit.reservedAmount);
      transaction.balanceEffect = 'No balance change';
      transaction.balanceEffectApplied = true;
    }
    deposit.lastUpdatedAt = card.lastUpdatedAt = new Date().toISOString();
    return;
  }
  const balance = transaction.paymentType === 'Credit card'
    ? state.balances.find((row) => row.kind === 'credit-card' && (!transaction.instrumentId || row.instrumentId === transaction.instrumentId))
    : state.balances.find((row) => row.kind === 'deposit' && row.accountId === transaction.accountId);
  if (!balance) return;
  if (action === 'hold') {
    if (incoming || (balance.kind === 'credit-card' && balance.availableBalance < amount)) return;
    balance.reservedAmount += amount;
    balance.availableBalance = balance.kind === 'credit-card' ? Math.max(0, Number(balance.creditLimit || 0) - balance.ledgerBalance - balance.reservedAmount) : balance.ledgerBalance - balance.reservedAmount;
    transaction.balanceEffect = 'Held';
  } else if (action === 'settle') {
    if (incoming || balance.kind === 'credit-card') balance.ledgerBalance += amount; else balance.ledgerBalance -= amount;
    if (transaction.balanceEffect === 'Held') balance.reservedAmount = Math.max(0, balance.reservedAmount - amount);
    balance.availableBalance = balance.kind === 'credit-card' ? Math.max(0, Number(balance.creditLimit || 0) - balance.ledgerBalance - balance.reservedAmount) : balance.ledgerBalance - balance.reservedAmount;
    transaction.balanceEffect = incoming ? 'Credited' : balance.kind === 'credit-card' ? 'Card spend posted' : 'Debited';
    transaction.balanceEffectApplied = true;
  } else {
    if (transaction.balanceEffect === 'Held') balance.reservedAmount = Math.max(0, balance.reservedAmount - amount);
    balance.availableBalance = balance.kind === 'credit-card' ? Math.max(0, Number(balance.creditLimit || 0) - balance.ledgerBalance - balance.reservedAmount) : balance.ledgerBalance - balance.reservedAmount;
    transaction.balanceEffect = 'No balance change'; transaction.balanceEffectApplied = true;
  }
  balance.lastUpdatedAt = new Date().toISOString();
}

function seedTransactions(): Array<Record<string, unknown>> {
  const examples = [
    ['TX-DEMO-001', 'UPI', 850, 'Sample Grocery Store', 'Approved', 'Payment control permits this simulated transfer.'],
    ['TX-DEMO-002', 'IMPS', 12500, 'Sample Rent Account', 'Approved', 'Payment control permits this simulated transfer.'],
    ['TX-DEMO-003', 'NEFT', 48000, 'Sample Supplier', 'Blocked', 'Stop Switch blocked this simulated transfer.'],
    ['TX-DEMO-004', 'RTGS', 175000, 'Sample Project Account', 'Approved', 'Payment control permits this simulated transfer.'],
    ['TX-DEMO-005', 'Debit card', 2350, 'Sample Department Store', 'Approved', 'Debit card control permits this simulated purchase.'],
    ['TX-DEMO-006', 'Credit card', 7200, 'Sample Online Shop', 'Rejected', 'Demo Trusted Person rejected this simulated request.'],
    ['TX-DEMO-007', 'UPI', 26500, 'Sample Travel Desk', 'Approved', 'Demo Trusted Person approved this eligible transfer.'],
    ['TX-DEMO-008', 'IMPS', 9900, 'Sample Utility Services', 'Blocked', 'IMPS payment control is switched off in this demo record.'],
  ] as const;
  return examples.map(([id, paymentType, amount, beneficiary, status, reason], index) => ({
    id, occurredAt: new Date(Date.now() - (examples.length - index) * 60_000).toISOString(),
    paymentType, paymentMethodId: paymentType === 'Debit card' ? 'DEMO-DEBIT-001' : paymentType === 'Credit card' ? 'DEMO-CREDIT-001' : `DEMO-${paymentType.toUpperCase()}-001`,
    customerId: 'DEMO-CUSTOMER-001', accountId: SEED_ACCOUNT.id, accountNumber: SEED_ACCOUNT.accountNumber,
    amount, currency: 'INR', beneficiary, status, result: status, reason, simulated: true, demoOnly: true,
  }));
}

type DemoState = {
  schemaVersion: number;
  customer: Record<string, unknown>;
  accounts: Array<Record<string, unknown>>;
  instruments: Array<Record<string, unknown>>;
  trustedPersons: Array<Record<string, unknown>>;
  controls: Record<string, boolean>;
  balances: ReturnType<typeof seedDemoBalances>;
  stopSwitchActive: boolean;
  tpm: { enabled: boolean; threshold: number; channels: string[]; activationState: string; coolingCompleted?: boolean; activatedOnce?: boolean };
  demoSettings: { approvalWindowSeconds: 60 | 90; activationCoolingSeconds: number };
  demoSession: Record<string, any>;
  transactions: Array<Record<string, unknown>>;
  approvalRequests: Array<Record<string, unknown>>;
};

function seedState(): DemoState {
  const customerId = 'DEMO-CUSTOMER-001';
  const accountId = 'DEMO-ACCOUNT-001';
  return {
    schemaVersion: 1,
    customer: { id: customerId, name: 'Demo Customer', address: 'DEMO ADDRESS, SAMPLE CITY', mobile: '+91 00000 00000', email: 'customer@example.test', demoOnly: true },
    accounts: [{ id: accountId, customerId, accountNumber: 'DEMO-ACCT-0001', accountType: 'Savings', status: 'Active', demoOnly: true }],
    balances: seedDemoBalances(accountId, [{ id: 'DEMO-CREDIT-001', type: 'Credit card', creditLimit: 100000, outstanding: 18000 }]),
    instruments: [
      { id: 'DEMO-DEBIT-001', accountId, type: 'Debit card', holder: 'DEMO CUSTOMER', cardNumber: DEMO_CARD_NUMBER, expiry: '12/30', cvv: '000', pin: '0000', masked: '•••• 0000', demoOnly: true },
      { id: 'DEMO-CREDIT-001', accountId, type: 'Credit card', holder: 'DEMO CUSTOMER', cardNumber: DEMO_CARD_NUMBER, expiry: '12/30', cvv: '000', pin: '0000', masked: '•••• 0000', demoOnly: true },
      { id: 'DEMO-UPI-001', accountId, type: 'UPI', upiId: 'demo.customer@example.test', status: 'Active', demoOnly: true },
      { id: 'DEMO-IMPS-001', accountId, type: 'IMPS', mmid: '0000000', mobile: '+91 00000 00000', status: 'Active', demoOnly: true },
      { id: 'DEMO-NEFT-001', accountId, type: 'NEFT', reference: 'DEMO-NEFT-REF-001', status: 'Active', demoOnly: true },
      { id: 'DEMO-RTGS-001', accountId, type: 'RTGS', reference: 'DEMO-RTGS-REF-001', status: 'Active', demoOnly: true },
    ],
    trustedPersons: [],
    controls: { UPI: true, IMPS: true, NEFT: true, RTGS: true, 'Debit card': true, 'Credit card': true },
    stopSwitchActive: false,
    tpm: { enabled: false, threshold: 25000, channels: ['UPI', 'IMPS', 'NEFT', 'RTGS'], activationState: 'OFF', coolingCompleted: false, activatedOnce: false },
    demoSettings: { approvalWindowSeconds: 60, activationCoolingSeconds: 60 },
    demoSession: {
      stopSwitchActive: false,
      controls: { UPI: true, IMPS: true, NEFT: true, RTGS: true, 'Debit card': true, 'Credit card': true },
      cardSettings: { debit: { ATM: true, POS: true, Online: true, Contactless: true, Domestic: true, International: false }, credit: { ATM: false, POS: true, Online: true, Contactless: true, Domestic: true, International: false } },
      trustedPersons: [],
      tpmEnabled: false, tpmThreshold: '25000', tpmChannels: ['UPI', 'IMPS', 'NEFT', 'RTGS'], paymentRequests: [], auditEvents: [], testCount: 0, updatedAt: 1, updatedBy: 'seed',
    },
    transactions: seedTransactions(),
    approvalRequests: [],
  };
}

function json(res: import('node:http').ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

type DemoUser = { id: string; name: string; email: string; salt: string; passwordHash: string; createdAt: string; demoOnly: true };
type DemoSession = { tokenHash: string; userId: string; expiresAt: number };
const isGuestDemoUser = (user: Pick<DemoUser, 'email'>) => user.email.startsWith('guest+') && user.email.endsWith('@demo.invalid');
const publicUser = (user: DemoUser) => ({ id: user.id, name: user.name, email: user.email, demoOnly: true, guest: isGuestDemoUser(user) });
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
function scopedFiles(userId = activeDemoUserId) {
  if (!userId) return FILES;
  const userDir = join(DATA_DIR, 'user-data', userId);
  return Object.fromEntries(Object.entries(FILES).map(([key, file]) => [key, join(userDir, relative(DATA_DIR, file))])) as typeof FILES;
}
async function readJsonFile<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; } catch { return fallback; }
}
async function writeJsonFile(file: string, value: unknown) {
  await mkdir(join(file, '..'), { recursive: true });
  const temporary = file + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2), 'utf8');
  await rename(temporary, file);
}
function derivePassword(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => scryptCallback(password, salt, 64, (error, result) => error ? reject(error) : resolve(result as Buffer)));
}
async function readUsers() { return readJsonFile<DemoUser[]>(USERS_FILE, []); }
async function readSessions() { return readJsonFile<DemoSession[]>(SESSIONS_FILE, []); }
async function makeSession(user: DemoUser, lifetime = AUTH_SESSION_MS) {
  const token = randomBytes(32).toString('base64url');
  const sessions = (await readSessions()).filter((item) => item.expiresAt > Date.now());
  sessions.push({ tokenHash: hashToken(token), userId: user.id, expiresAt: Date.now() + lifetime });
  await writeJsonFile(SESSIONS_FILE, sessions);
  return token;
}
async function userForToken(token: string | undefined) {
  if (!token) return null;
  const hash = hashToken(token);
  const sessions = await readSessions();
  const session = sessions.find((item) => item.tokenHash === hash && item.expiresAt > Date.now());
  if (!session) return null;
  return (await readUsers()).find((item) => item.id === session.userId) || null;
}
async function removeExpiredGuestUsers() {
  const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const users = await readUsers();
  const expired = users.filter((user) => isGuestDemoUser(user) && /^GST-[a-f0-9]{16}$/.test(user.id) && Date.parse(user.createdAt) < cutoff);
  if (!expired.length) return;
  const expiredIds = new Set(expired.map((user) => user.id));
  await writeJsonFile(USERS_FILE, users.filter((user) => !expiredIds.has(user.id)));
  await writeJsonFile(SESSIONS_FILE, (await readSessions()).filter((session) => !expiredIds.has(session.userId) && session.expiresAt > Date.now()));
  await Promise.all(expired.map((user) => rm(join(DATA_DIR, 'user-data', user.id), { recursive: true, force: true })));
}
function makeUserDemoState(user: DemoUser): DemoState {
  const state = seedState();
  const suffix = user.id.slice(-8).toUpperCase();
  const customerId = 'DEMO-CUSTOMER-' + suffix;
  const accountId = 'DEMO-ACCOUNT-' + suffix;
  state.customer = { ...state.customer, id: customerId, name: user.name, email: user.email };
  state.accounts = state.accounts.map((account) => ({ ...account, id: accountId, customerId, accountNumber: 'DEMO-ACCT-' + suffix }));
  state.instruments = state.instruments.map((instrument) => ({ ...instrument, accountId, holder: user.name.toUpperCase() }));
  state.trustedPersons = state.trustedPersons.map((person) => ({ ...person, customerId }));
  state.balances = state.balances.map((balance) => ({ ...balance, accountId, instrumentId: balance.kind === 'credit-card' ? 'DEMO-CREDIT-' + suffix : undefined }));
  state.transactions = state.transactions.map((transaction) => ({ ...transaction, customerId, accountId, accountNumber: 'DEMO-ACCT-' + suffix }));
  return state;
}


function customerPreviewSnapshot(state: DemoState) {
  const transactions = state.transactions.slice().sort((a, b) =>
    Date.parse(String(b.occurredAt || 0)) - Date.parse(String(a.occurredAt || 0))
  ).slice(0, 100).map((row) => ({
    id: row.id, occurredAt: row.occurredAt, paymentType: row.paymentType,
    amount: row.amount, currency: row.currency, beneficiary: row.beneficiary,
    status: row.status, result: row.result, reason: row.reason, simulated: row.simulated,
  }));
  const approvalRequests = state.approvalRequests.map((request) => {
    const transaction = state.transactions.find((row) => row.id === request.transactionId);
    return {
      id: request.id, transactionId: request.transactionId, trustedPersonId: request.trustedPersonId,
      paymentType: transaction?.paymentType, amount: transaction?.amount, currency: transaction?.currency || 'INR', transactionAt: transaction?.occurredAt,
      beneficiary: transaction?.beneficiary, createdAt: request.createdAt, expiresAt: request.expiresAt,
      status: request.status,
    };
  });
  return { transactions, approvalRequests, balances: state.balances, tpm: { enabled: state.tpm.enabled, activationState: state.tpm.activationState, coolingCompleted: state.tpm.coolingCompleted === true, activationEndsAt: (state.tpm as any).activationEndsAt || null, coolingRemainingSeconds: state.tpm.activationState === 'Cooling' ? Math.max(0, Math.ceil((Number((state.tpm as any).activationEndsAt) - Date.now()) / 1000)) : 0, activationGuidancePending: Boolean((state.tpm as any).activationGuidancePending), activationGuidanceAt: (state.tpm as any).activationGuidanceAt || null } };
}
function responseStateForOrigin(state: DemoState, origin: string | undefined) {
  if (origin === 'http://' + HOST + ':' + PORT || origin === 'http://localhost:4179') return state;
  return customerPreviewSnapshot(state);
}

async function body(req: import('node:http').IncomingMessage) {
  let raw = '';
  for await (const part of req) {
    raw += part;
    if (raw.length > 250_000) throw new Error('Request body is too large.');
  }
  return raw ? JSON.parse(raw) as Record<string, any> : {};
}

async function saveState(state: DemoState, userId = activeDemoUserId) {
  const files = scopedFiles(userId);
  const dataDirectory = userId ? join(DATA_DIR, 'user-data', userId) : DATA_DIR;
  await mkdir(dataDirectory, { recursive: true });
  const cardRows = state.instruments.filter((item) => /card/i.test(String(item.type || '')));
  const paymentRows = state.instruments.filter((item) => !/card/i.test(String(item.type || '')));
  const controls = { controls: state.controls, stopSwitchActive: state.stopSwitchActive, tpm: state.tpm, demoSettings: state.demoSettings };
  const accountId = String(state.accounts[0]?.id || 'DEMO-ACCOUNT-001');
  const paymentMethods = state.instruments.filter((item) => !/card/i.test(String(item.type || '')));
  const relationships = [{ id: accountId, customerId: state.customer.id, accountId, mobile: state.customer.mobile, email: state.customer.email, upiIds: paymentMethods.filter((item) => item.type === 'UPI').map((item) => item.upiId), impsIds: paymentMethods.filter((item) => item.type === 'IMPS').map((item) => item.mmid), kycId: 'DEMO-KYC-001', demoOnly: true }];
  const kyc = [{ id: 'DEMO-KYC-001', customerId: state.customer.id, pan: 'ABCDE1234F', aadhaar: '0000 0000 0000', verificationStatus: 'Demo verified', demoOnly: true }];
  const values: Array<[string, unknown]> = [
    [files.customers, [state.customer]], [files.accounts, state.accounts], [files.cards, cardRows],
    [files.paymentMethods, paymentRows], [files.relationships, relationships], [files.kyc, kyc], [files.trustedPersons, state.trustedPersons], [files.controls, controls], [files.balances, state.balances],
    [files.demoSession, state.demoSession], [files.transactions, state.transactions], [files.approvals, state.approvalRequests],
  ];
  for (const [file, value] of values) {
    const tempFile = file + '.tmp';
    await writeFile(tempFile, JSON.stringify(value, null, 2), 'utf8');
    await rename(tempFile, file);
  }
}

async function readState(userId = activeDemoUserId): Promise<DemoState> {
  const files = scopedFiles(userId);
  await mkdir(userId ? join(DATA_DIR, 'user-data', userId) : DATA_DIR, { recursive: true });
  if (!existsSync(files.customers)) {
    if (!userId && existsSync(DB_FILE)) {
      try {
        const oldState = JSON.parse(await readFile(DB_FILE, 'utf8')) as DemoState;
        const seed = seedState();
        oldState.customer = { ...seed.customer, ...oldState.customer };
        oldState.instruments = oldState.instruments.map((item) => /card/i.test(String(item.type || '')) ? { ...item, pin: item.pin || '0000' } : item);
        await saveState(oldState, userId); return oldState;
      }
      catch { /* Recover with fresh demo fixtures if the older local file is invalid. */ }
    }
    const initial = userId ? makeUserDemoState((await readUsers()).find((item) => item.id === userId) || { id: userId, name: 'Demo Customer', email: 'customer@example.test' } as DemoUser) : seedState(); await saveState(initial, userId); return initial;
  }
  const readJson = async <T,>(file: string, fallback: T): Promise<T> => {
    try { return JSON.parse(await readFile(file, 'utf8')) as T; } catch { return fallback; }
  };
  const base = seedState();
  const [customers, accounts, cards, paymentMethods, trustedPersons, controlData, balances, demoSession, transactions, approvals] = await Promise.all([
    readJson(files.customers, [base.customer]), readJson(files.accounts, base.accounts), readJson(files.cards, base.instruments.filter((item) => /card/i.test(String(item.type)))),
    readJson(files.paymentMethods, base.instruments.filter((item) => !/card/i.test(String(item.type)))), readJson(files.trustedPersons, base.trustedPersons),
    readJson(files.controls, { controls: base.controls, stopSwitchActive: base.stopSwitchActive, tpm: base.tpm, demoSettings: base.demoSettings }),
    readJson(files.balances, base.balances), readJson(files.demoSession, base.demoSession), readJson(files.transactions, base.transactions), readJson(files.approvals, base.approvalRequests),
  ]);
  const customer = { ...base.customer, ...(customers[0] || {}) };
  const instruments = [...cards, ...paymentMethods].map((item) => /card/i.test(String(item.type || '')) ? { ...item, pin: item.pin || '0000' } : item);
  const normalizedBalances = balances.map((balance) => ({ ...balance, accountId: balance.accountId === base.accounts[0].id ? String(accounts[0]?.id || balance.accountId) : balance.accountId, ...(balance.kind === 'credit-card' && balance.instrumentId === 'DEMO-CREDIT-001' ? { instrumentId: instruments.find((item) => item.type === 'Credit card')?.id || balance.instrumentId, accountId: String(accounts[0]?.id || balance.accountId) } : {}) }));
  if (!existsSync(files.balances)) await writeJsonFile(files.balances, normalizedBalances);
  return { ...base, customer, accounts, instruments, trustedPersons, ...controlData, balances: normalizedBalances, demoSession, transactions, approvalRequests: approvals } as DemoState;
}

async function addAudit(event: string, actor = 'Demo operator', refs: Record<string, unknown> = {}) {
  const auditFile = activeDemoUserId ? join(DATA_DIR, 'user-data', activeDemoUserId, 'audit-log.ndjson') : AUDIT_FILE;
  await mkdir(join(auditFile, '..'), { recursive: true });
  const entry = { id: 'AUD-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), occurredAt: new Date().toISOString(), actor, event, ...refs };
  await appendFile(auditFile, JSON.stringify(entry) + '\n', 'utf8');
  return entry;
}

const tpAuditDetails = (person?: Record<string, any>) => ({ trustedPersonId: String(person?.recordId || person?.id || ''), trustedPersonName: String(person?.name || ''), trustedPersonRole: String(person?.role || '') });

async function appendTransaction(row: Record<string, unknown>) {
  const transactionFile = activeDemoUserId ? join(DATA_DIR, 'user-data', activeDemoUserId, 'transaction-log.ndjson') : TRANSACTION_FILE;
  await mkdir(join(transactionFile, '..'), { recursive: true });
  await appendFile(transactionFile, JSON.stringify({ ...row, recordedAt: new Date().toISOString() }) + '\n', 'utf8');
}

function validSyntheticState(input: Record<string, any>): boolean {
  if (!Array.isArray(input.accounts) || !Array.isArray(input.instruments) || !Array.isArray(input.trustedPersons)) return false;
  const fakeMobile = (value: unknown) => /^\+?91\d{10}$/.test(String(value || '').replace(/[\s()-]/g, ''));
  const fakeCards = input.instruments.filter((item: Record<string, unknown>) => /card/i.test(String(item.type || '')));
  return String(input.customer?.email || '').endsWith('@example.test')
    && fakeMobile(input.customer?.mobile)
    && Boolean(String(input.customer?.address || '').trim())
    && input.accounts.every((item: Record<string, unknown>) => String(item.accountNumber || '').startsWith('DEMO-'))
    && input.trustedPersons.every((item: Record<string, unknown>) => String(item.email || '').endsWith('@example.test') && fakeMobile(item.mobile))
    && input.instruments.every((item: Record<string, unknown>) => {
      if (/card/i.test(String(item.type || ''))) {
        return /^0{13,19}$/.test(String(item.cardNumber || '').replace(/\D/g, '')) && /^0{3,4}$/.test(String(item.cvv || '')) && /^0{4,6}$/.test(String(item.pin || ''));
      }
      if (item.type === 'UPI') return String(item.upiId || '').endsWith('@example.test');
      if (item.type === 'IMPS') return /^0{7}$/.test(String(item.mmid || '')) && fakeMobile(item.mobile);
      return true;
    })
    && fakeCards.length > 0;
}

async function expireApprovals(state: DemoState) {
  const now = Date.now();
  let changed = false;
  for (const person of Array.isArray(state.demoSession.trustedPersons) ? state.demoSession.trustedPersons : []) {
    if (person.role === 'Alternate' && (person.status === 'Accepted' || person.status === 'Registered') && !person.coolingCompleted && Number(person.coolingEndsAt) > 0 && Number(person.coolingEndsAt) <= now) {
      person.coolingCompleted = true;
      person.activationGuidancePending = true;
      person.activationGuidanceAt = now;
      const storedPerson = state.trustedPersons.find((record) => String(record.recordId || record.id) === String(person.recordId || person.id));
      if (storedPerson) { storedPerson.coolingCompleted = true; (storedPerson as any).activationGuidancePending = true; (storedPerson as any).activationGuidanceAt = now; }
      state.demoSession.updatedAt = now;
      state.demoSession.updatedBy = 'system';
      const refs = tpAuditDetails(person);
      await addAudit('TP_COOLING_COMPLETED_ALTERNATE', 'System', refs);
      await addAudit('TP_ALTERNATE_ACTIVATION_GUIDANCE_SENT', 'System', refs);
      changed = true;
    }
  }
  if (state.tpm.activationState === 'Cooling' && Number((state.tpm as any).activationEndsAt) <= now) {
    const primary = (state.demoSession.trustedPersons || []).find((person: Record<string, any>) => person.role === 'Primary' && (person.status === 'Accepted' || person.status === 'Registered'));
    if (primary) { primary.coolingCompleted = true; await addAudit('TP_COOLING_COMPLETED_PRIMARY', 'System', tpAuditDetails(primary)); }
    state.tpm.activationState = 'Ready';
    state.tpm.enabled = false;
    state.tpm.coolingCompleted = true;
    (state.tpm as any).activationGuidancePending = true;
    (state.tpm as any).activationGuidanceAt = now;
    delete (state.tpm as any).activationEndsAt;
    state.demoSession.tpmEnabled = false;
    state.demoSession.updatedAt = now;
    state.demoSession.updatedBy = 'system';
    await addAudit('TPM_COOLING_COMPLETED', 'System', primary ? tpAuditDetails(primary) : {});
    await addAudit('TPM_ACTIVATION_GUIDANCE_SENT', 'System', primary ? tpAuditDetails(primary) : {});
    changed = true;
  }
  for (const request of state.approvalRequests) {
    if (request.status === 'Pending approval' && Number(request.expiresAt) <= now) {
      request.status = 'Expired';
      const transaction = state.transactions.find((item) => item.id === request.transactionId);
      if (transaction) { transaction.status = 'Expired'; applyDemoBalanceEffect(state, transaction, 'release'); }
        await addAudit('TP_APPROVAL_EXPIRED', 'System', { requestId: request.id, transactionId: request.transactionId, paymentType: transaction?.paymentType || '—', amount: transaction?.amount || 0 });
      if (transaction) await appendTransaction(transaction);
      changed = true;
    }
  }
  if (changed) await saveState(state);
  return state;
}

async function handler(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) {
  const path = new URL(req.url || '/', `http://${HOST}:${PORT}`).pathname;
  const origin = req.headers.origin;
  const allowedOrigins = new Set([`http://${HOST}:5173`, 'http://localhost:5173', `http://${HOST}:${PORT}`, `http://localhost:${PORT}`]);
  if (origin && !allowedOrigins.has(origin)) { json(res, 403, { error: 'This local demo backend accepts requests only from the TrustFlow demo ports.' }); return; }
  if (origin) res.setHeader('access-control-allow-origin', origin);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS', 'access-control-allow-headers': 'content-type,authorization' });
    res.end(); return;
  }
  activeDemoUserId = undefined;
  const authorization = String(req.headers.authorization || '');
  const authenticatedUser = await userForToken(authorization.startsWith('Bearer ') ? authorization.slice(7) : undefined);
  const customerOrigin = origin === `http://${HOST}:5173` || origin === 'http://localhost:5173';
  const isAuthRoute = path.startsWith('/api/auth/');
  if (authenticatedUser) activeDemoUserId = authenticatedUser.id;
  if (!authenticatedUser && !customerOrigin) {
    const selectedUserId = String(req.headers['x-trustflow-user-id'] || '');
    if (selectedUserId && (await readUsers()).some((user) => user.id === selectedUserId)) activeDemoUserId = selectedUserId;
  }
  if (customerOrigin && path.startsWith('/api/') && !isAuthRoute && !authenticatedUser) { json(res, 401, { error: 'Please sign in to your TrustFlow demo account.' }); return; }
  if (req.method === 'POST' && path === '/api/auth/demo') {
    await removeExpiredGuestUsers();
    const suffix = randomBytes(8).toString('hex');
    const user: DemoUser = { id: 'GST-' + suffix, name: 'Demo Visitor', email: 'guest+' + suffix + '@demo.invalid', salt: randomBytes(16).toString('hex'), passwordHash: randomBytes(64).toString('hex'), createdAt: new Date().toISOString(), demoOnly: true };
    const users = await readUsers();
    users.push(user);
    await writeJsonFile(USERS_FILE, users);
    activeDemoUserId = user.id;
    await saveState(makeUserDemoState(user));
    await addAudit('DEMO_GUEST_STARTED', 'Visitor');
    const token = await makeSession(user, GUEST_SESSION_MS);
    json(res, 201, { token, user: publicUser(user) }); return;
  }
  if (req.method === 'POST' && path === '/api/auth/signup') {
    const input = await body(req);
    const name = String(input.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const email = String(input.email || '').trim().toLowerCase().slice(0, 254);
    const password = String(input.password || '');
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 200) { json(res, 400, { error: 'Enter a name, a valid email, and a password of at least 8 characters.' }); return; }
    const users = await readUsers();
    if (users.some((item) => item.email.toLowerCase() === email)) { json(res, 409, { error: 'An account with this email already exists. Sign in instead.' }); return; }
    const salt = randomBytes(16).toString('hex');
    const passwordHash = (await derivePassword(password, salt)).toString('hex');
    const user: DemoUser = { id: 'USR-' + randomBytes(8).toString('hex'), name, email, salt, passwordHash, createdAt: new Date().toISOString(), demoOnly: true };
    users.push(user); await writeJsonFile(USERS_FILE, users);
    activeDemoUserId = user.id; await saveState(makeUserDemoState(user)); await addAudit('DEMO_USER_SIGNED_UP', user.name);
    const token = await makeSession(user); json(res, 201, { token, user: publicUser(user) }); return;
  }
  if (req.method === 'POST' && path === '/api/auth/login') {
    const input = await body(req); const email = String(input.email || '').trim().toLowerCase(); const password = String(input.password || '');
    const user = (await readUsers()).find((item) => item.email.toLowerCase() === email);
    if (!user || password.length > 200) { json(res, 401, { error: 'Email or password is incorrect.' }); return; }
    const candidate = await derivePassword(password, user.salt); const expected = Buffer.from(user.passwordHash, 'hex');
    if (candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) { json(res, 401, { error: 'Email or password is incorrect.' }); return; }
    const token = await makeSession(user); activeDemoUserId = user.id; json(res, 200, { token, user: publicUser(user) }); return;
  }
  if (req.method === 'GET' && path === '/api/auth/me') {
    if (!authenticatedUser) { json(res, 401, { error: 'Please sign in to your TrustFlow demo account.' }); return; }
    json(res, 200, { user: publicUser(authenticatedUser) }); return;
  }
  if (req.method === 'POST' && path === '/api/auth/logout') {
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    await writeJsonFile(SESSIONS_FILE, (await readSessions()).filter((item) => item.tokenHash !== hashToken(token)));
    json(res, 200, { signedOut: true }); return;
  }
  if (req.method === 'POST' && path === '/api/feedback') {
    if (!activeDemoUserId) { json(res, 401, { error: 'Sign in to save feedback to your demo account.' }); return; }
    const input = await body(req);
    const rating = Number(input.rating);
    const area = String(input.area || 'stop-switch');
    const view = input.view === 'mobile' ? 'mobile' : 'web';
    const message = String(input.message || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 1000);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !['stop-switch', 'trusted-person-mechanism'].includes(area) || message.length < 3) {
      json(res, 400, { error: 'Choose a rating and area, then add feedback of at least 3 characters.' }); return;
    }
    const feedbackFile = join(DATA_DIR, 'user-data', activeDemoUserId, 'feedback.json');
    const feedback = await readJsonFile<Array<Record<string, unknown>>>(feedbackFile, []);
    const entry = { id: 'FB-' + randomBytes(8).toString('hex'), submittedAt: new Date().toISOString(), rating, area, view, message, demoOnly: true };
    await writeJsonFile(feedbackFile, [entry, ...feedback].slice(0, 1000));
    json(res, 201, { id: entry.id, submittedAt: entry.submittedAt }); return;
  }
  if (path.startsWith('/api/admin/') && customerOrigin) { json(res, 403, { error: 'Backend account management is available only in the separate local backend console.' }); return; }
  if (req.method === 'GET' && path === '/api/admin/users') {
    const users = (await readUsers()).map(({ id, name, email, createdAt }) => ({ id, name, email, createdAt }));
    json(res, 200, { users }); return;
  }
  if ((req.method === 'PUT' || req.method === 'DELETE') && path === '/api/admin/user-action') {
    const input = await body(req);
    const userId = String(input.userId || '');
    const users = await readUsers();
    const user = users.find((item) => item.id === userId);
    if (!user) { json(res, 404, { error: 'Tester account was not found.' }); return; }
    if (req.method === 'DELETE') {
      await writeJsonFile(USERS_FILE, users.filter((item) => item.id !== userId));
      await writeJsonFile(SESSIONS_FILE, (await readSessions()).filter((session) => session.userId !== userId));
      await rm(join(DATA_DIR, 'user-data', userId), { recursive: true, force: true });
      json(res, 200, { deleted: true }); return;
    }
    const password = String(input.password || '');
    if (password.length < 8 || password.length > 200) { json(res, 400, { error: 'Use a password between 8 and 200 characters.' }); return; }
    user.salt = randomBytes(16).toString('hex');
    user.passwordHash = (await derivePassword(password, user.salt)).toString('hex');
    await writeJsonFile(USERS_FILE, users);
    await writeJsonFile(SESSIONS_FILE, (await readSessions()).filter((session) => session.userId !== userId));
    json(res, 200, { passwordReset: true }); return;
  }
  if (req.method === 'GET' && path === '/') {
    try { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(await readFile(join(process.cwd(), 'server', 'admin.html'))); }
    catch { res.writeHead(500); res.end('Demo backend console could not be loaded.'); }
    return;
  }
  if (req.method === 'GET' && path === '/api/demo-settings') { const state = await expireApprovals(await readState()); json(res, 200, state.demoSettings); return; }
  if (req.method === 'GET' && path === '/api/demo-session') { const state = await expireApprovals(await readState()); json(res, 200, { ...state.demoSession, activationState: state.tpm.activationState, demoSettings: state.demoSettings }); return; }
  if (req.method === 'GET' && path === '/api/customer-preview') { const state = await expireApprovals(await readState()); json(res, 200, customerPreviewSnapshot(state)); return; }
  if (path === '/api/state' && origin && (origin === `http://${HOST}:5173` || origin === 'http://localhost:5173')) { json(res, 403, { error: 'Full demo records are available only in the local backend console.' }); return; }
  if (req.method === 'GET' && path === '/api/state') { json(res, 200, await expireApprovals(await readState())); return; }
  if (req.method === 'GET' && path === '/api/audit') {
    try { json(res, 200, (await readFile(activeDemoUserId ? join(DATA_DIR, 'user-data', activeDemoUserId, 'audit-log.ndjson') : AUDIT_FILE, 'utf8')).trim().split('\n').filter(Boolean).slice(-500).reverse().map((line) => JSON.parse(line))); }
    catch { json(res, 200, []); }
    return;
  }
  if (req.method === 'GET' && path === '/api/audit.csv') {
    try {
      const auditFile = activeDemoUserId ? join(DATA_DIR, 'user-data', activeDemoUserId, 'audit-log.ndjson') : AUDIT_FILE;
      const rows = (await readFile(auditFile, 'utf8')).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
      const csv = ['id,occurredAt,actor,event,paymentType,amount,transactionId,requestId', ...rows.map((row) => [row.id,row.occurredAt,row.actor,row.event,row.paymentType || '',row.amount ?? '',row.transactionId || '',row.requestId || ''].map((value) => '"' + String(value).replaceAll('"','""') + '"').join(','))].join('\r\n');
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="trustflow-demo-audit.csv"' }); res.end(csv);
    } catch { res.writeHead(200, { 'content-type': 'text/csv' }); res.end('id,occurredAt,actor,event,paymentType,amount,transactionId,requestId'); }
    return;
  }
  try {
    if (req.method === 'PUT' && path === '/api/state') {
      const input = await body(req);
      if (!validSyntheticState(input)) { json(res, 400, { error: 'Use synthetic demo records only and include linked record lists.' }); return; }
      const previous = await readState();
      const state = { ...seedState(), ...input, schemaVersion: 1 } as DemoState;
      if (previous.tpm.coolingCompleted || previous.tpm.enabled || previous.tpm.activationState === 'Active') state.tpm.coolingCompleted = true;
      // The local backend console is an explicit demo control surface. Its TPM toggle
      // may set the demo directly to Active; customer-side activation still uses cooling.
      if (state.tpm.enabled && state.tpm.activationState !== 'Cooling') { state.tpm.activationState = 'Active'; state.tpm.coolingCompleted = true; state.tpm.activatedOnce = true; }
      if (state.tpm.enabled && (!(state.tpm.threshold > 0) || !state.tpm.channels.length || !state.trustedPersons.some((person) => person.role === 'Primary' && person.status === 'Registered'))) {
        json(res, 400, { error: 'TPM can be active only after cooling completes with a valid threshold, selected channel, and registered Primary.' }); return;
      }
      state.customer = { ...state.customer, demoOnly: true };
      state.accounts = state.accounts.map((item) => ({ ...item, demoOnly: true }));
      state.instruments = state.instruments.map((item) => ({ ...item, demoOnly: true }));
      state.trustedPersons = state.trustedPersons.map((item) => ({ ...item, demoOnly: true }));
      if (!state.tpm.enabled && state.tpm.activationState === 'Active') { state.tpm.activationState = state.tpm.coolingCompleted ? 'Ready' : 'OFF'; delete (state.tpm as any).activationEndsAt; }
      state.demoSession = { ...state.demoSession, stopSwitchActive: state.stopSwitchActive, controls: state.controls, tpmEnabled: state.tpm.enabled, tpmThreshold: String(state.tpm.threshold), tpmChannels: state.tpm.channels, trustedPersons: state.trustedPersons.map((person, index) => ({ id: index + 1, name: person.name, phone: person.mobile, relationship: person.relationship, role: person.role, status: person.status === 'Registered' ? 'Registered' : 'Pending acceptance' })), updatedAt: Date.now(), updatedBy: 'backend-console' };
      await saveState(state);
      if (JSON.stringify(previous.customer) !== JSON.stringify(state.customer)) await addAudit('CUSTOMER_DEMO_PROFILE_UPDATED', 'Demo operator');
      if (JSON.stringify(previous.accounts) !== JSON.stringify(state.accounts) || JSON.stringify(previous.instruments) !== JSON.stringify(state.instruments)) await addAudit('LINKED_DEMO_PAYMENT_RECORDS_UPDATED', 'Demo operator');
      for (const person of state.trustedPersons) {
        const old = previous.trustedPersons.find((item) => item.id === person.id);
        if (!old) await addAudit('TP_REGISTERED_' + (person.status === 'Registered' ? 'ACCEPTED' : 'PENDING'), 'Demo operator', { trustedPersonId: person.id });
        else if (old.status !== person.status && person.status === 'Registered') await addAudit('TP_ACCEPTANCE_RECORDED', 'Trusted Person', { trustedPersonId: person.id });
      }
      for (const old of previous.trustedPersons) if (!state.trustedPersons.some((person) => person.id === old.id)) await addAudit('TP_REMOVED', 'Demo operator', { trustedPersonId: old.id });
      if (previous.stopSwitchActive !== state.stopSwitchActive) await addAudit(state.stopSwitchActive ? 'STOP_SWITCH_ACTIVATED' : 'STOP_SWITCH_DEACTIVATED', 'Demo operator');
      if (JSON.stringify(previous.controls) !== JSON.stringify(state.controls)) await addAudit('PAYMENT_CONTROLS_UPDATED', 'Demo operator');
      if (JSON.stringify(previous.tpm) !== JSON.stringify(state.tpm)) await addAudit('TPM_CONFIGURATION_UPDATED', 'Demo operator');
      json(res, 200, state); return;
    }
    if (req.method === 'PUT' && path === '/api/demo-session') {
      const input = await body(req);
      const state = await readState();
      const session = input.session as Record<string, any> | undefined;
      if (!session || !Array.isArray(session.paymentRequests) || !Array.isArray(session.trustedPersons) || !session.controls) { json(res, 400, { error: 'The demo session data is incomplete.' }); return; }
      const previousStopSwitchActive = !!state.stopSwitchActive;
      const previousPeople = Array.isArray(state.demoSession.trustedPersons) ? state.demoSession.trustedPersons : [];
      const incomingPeople = session.trustedPersons.map((person: Record<string, any>) => ({ ...person }));
      for (const person of incomingPeople) {
        const previous = previousPeople.find((candidate: Record<string, any>) => String(candidate.id) === String(person.id));
        person.recordId = String(previous?.recordId || person.recordId || 'TP-' + String(person.id || Date.now()));
      }
      const personKey = (person: Record<string, any>) => person.id !== undefined && person.id !== null ? `id:${person.id}` : `${person.role === 'Primary' ? 'Primary' : 'Alternate'}:${String(person.name || '').trim()}`;
      const previousPersonKeys = new Set(previousPeople.map(personKey));
      const incomingPersonKeys = new Set(incomingPeople.map(personKey));
      for (const person of incomingPeople) if (!previousPersonKeys.has(personKey(person))) await addAudit('TP_INVITATION_SENT_' + (person.role === 'Primary' ? 'PRIMARY' : 'ALTERNATE'), 'Customer', tpAuditDetails(person));
      const declinedPersonId = String(input.trustedPersonDeclinedId || '');
      for (const person of previousPeople) if (!incomingPersonKeys.has(personKey(person))) {
        const pendingInvitation = person.status === 'Pending acceptance' || person.status === 'Invitation pending acceptance';
        const declinedByTrustedPerson = pendingInvitation && declinedPersonId !== '' && [String(person.id || ''), String(person.recordId || '')].includes(declinedPersonId);
        await addAudit(declinedByTrustedPerson ? 'TP_INVITATION_DECLINED' : pendingInvitation ? 'TP_INVITATION_REMOVED' : 'TP_REMOVED', declinedByTrustedPerson ? 'Trusted Person' : 'Customer', tpAuditDetails(person));
      }
      for (const person of incomingPeople) {
        const previous = previousPeople.find((candidate: Record<string, any>) => personKey(candidate) === personKey(person));
        const wasAccepted = previous && (previous.status === 'Pending acceptance' || previous.status === 'Invitation pending acceptance');
        const isAccepted = person.status === 'Accepted' || person.status === 'Registered';
        if (wasAccepted && isAccepted) await addAudit('TP_INVITATION_ACCEPTED_' + (person.role === 'Primary' ? 'PRIMARY' : 'ALTERNATE'), 'Trusted Person', tpAuditDetails(person));
        else if (previous && ['name', 'phone', 'relationship', 'role'].some((key) => String(previous[key] || '') !== String(person[key] || ''))) await addAudit('TP_DETAILS_UPDATED', 'Customer', tpAuditDetails(person));
        if (!isAccepted) continue;
        const previouslyAccepted = previous && (previous.status === 'Accepted' || previous.status === 'Registered');
        const configuredEndsAt = Number(person.coolingEndsAt) || 0;
        if (!previouslyAccepted || wasAccepted) {
          const seconds = Math.max(0, Number(state.demoSettings.activationCoolingSeconds) || 0);
          person.coolingEndsAt = Date.now() + seconds * 1000;
          person.coolingCompleted = seconds === 0;
          if (person.role === 'Alternate' && seconds > 0) await addAudit('TP_COOLING_STARTED_ALTERNATE', 'System', tpAuditDetails(person));
        } else if (!person.coolingCompleted && !configuredEndsAt) {
          if (previous.role === 'Primary' && state.tpm.activationState === 'Cooling' && Number((state.tpm as any).activationEndsAt) > Date.now()) {
            person.coolingEndsAt = Number((state.tpm as any).activationEndsAt);
          } else if (previous.role === 'Primary' && (state.tpm.coolingCompleted || state.tpm.enabled || state.tpm.activationState === 'Active' || state.tpm.activationState === 'Ready')) {
            person.coolingCompleted = true;
          } else if (previous.role === 'Primary') {
            const seconds = Math.max(0, Number(state.demoSettings.activationCoolingSeconds) || 0);
            person.coolingEndsAt = Date.now() + seconds * 1000;
            person.coolingCompleted = seconds === 0;
            if (seconds > 0) {
              state.tpm.enabled = false;
              state.tpm.coolingCompleted = false;
              state.tpm.activationState = 'Cooling';
              (state.tpm as any).activationEndsAt = person.coolingEndsAt;
              state.demoSession.tpmEnabled = false;
              await addAudit('TPM_COOLING_STARTED_AFTER_PRIMARY_ACCEPTANCE', 'System', tpAuditDetails(person));
            } else { state.tpm.coolingCompleted = true; state.tpm.activationState = 'Ready'; }
          } else {
            const seconds = Math.max(0, Number(state.demoSettings.activationCoolingSeconds) || 0);
            person.coolingEndsAt = Date.now() + seconds * 1000;
            person.coolingCompleted = seconds === 0;
            if (seconds > 0) await addAudit('TP_COOLING_STARTED_ALTERNATE', 'System', tpAuditDetails(person));
          }
        }
        if (Number(person.coolingEndsAt) > 0 && Number(person.coolingEndsAt) <= Date.now()) person.coolingCompleted = true;
      }
      const coolingPromotion = incomingPeople.find((person: Record<string, any>) => {
        const previous = previousPeople.find((candidate: Record<string, any>) => personKey(candidate) === personKey(person));
        return person.role === 'Primary' && previous?.role === 'Alternate';
      });
      if (coolingPromotion && coolingPromotion.status !== 'Accepted' && coolingPromotion.status !== 'Registered') { json(res, 400, { error: 'This Alternate must accept their invitation and complete their personal cooling period before becoming Primary.' }); return; }
      if (coolingPromotion && !coolingPromotion.coolingCompleted) {
        const remaining = Math.max(1, Math.ceil((Number(coolingPromotion.coolingEndsAt) - Date.now()) / 1000));
        json(res, 400, { error: `This Trusted Person must finish their personal cooling period before becoming Primary (${remaining} seconds remaining).` }); return;
      }
      const acceptedPrimary = incomingPeople.find((person: Record<string, any>) => person.role === 'Primary' && (person.status === 'Accepted' || person.status === 'Registered'));
      const primaryWasAccepted = acceptedPrimary && previousPeople.some((person: Record<string, any>) => person.role === 'Primary' && (person.status === 'Accepted' || person.status === 'Registered') && String(person.phone || '') === String(acceptedPrimary.phone || ''));
      const primaryJustAccepted = Boolean(acceptedPrimary && !primaryWasAccepted);
      const primaryPromoted = Boolean(acceptedPrimary && previousPeople.some((person: Record<string, any>) => person.role === 'Alternate' && (person.status === 'Accepted' || person.status === 'Registered') && String(person.phone || '') === String(acceptedPrimary.phone || '')));
      state.demoSession = { ...state.demoSession, ...session, demoOnly: true, trustedPersons: incomingPeople.map((person: Record<string, unknown>) => ({ ...person, demoOnly: true })), paymentRequests: session.paymentRequests.map((request: Record<string, unknown>) => ({ ...request, demoOnly: true })), updatedAt: Date.now(), updatedBy: String(input.clientId || 'demo-tab') };
      state.stopSwitchActive = !!session.stopSwitchActive;
      if (previousStopSwitchActive !== state.stopSwitchActive) {
        await addAudit(state.stopSwitchActive ? 'STOP_SWITCH_ACTIVATED' : 'STOP_SWITCH_DEACTIVATED', 'Customer');
      }
      state.controls = session.controls;
      const tpmWasEnabled = state.tpm.enabled;
      if (state.tpm.enabled || state.tpm.activationState === 'Active') state.tpm.coolingCompleted = true;
      state.tpm.enabled = !!session.tpmEnabled;
      if (state.tpm.enabled && state.tpm.activationState !== 'Cooling') { state.tpm.activationState = 'Active'; state.tpm.coolingCompleted = true; state.tpm.activatedOnce = true; }
      if (!state.tpm.enabled && state.tpm.activationState !== 'Cooling') {
        state.tpm.activationState = state.tpm.coolingCompleted ? 'Ready' : 'OFF';
        delete (state.tpm as any).activationEndsAt;
      }
      state.tpm.threshold = Number(session.tpmThreshold) || 0;
      state.tpm.channels = session.tpmChannels;
      if (primaryJustAccepted && primaryPromoted && acceptedPrimary?.coolingCompleted) {
        state.tpm.enabled = false;
        state.tpm.coolingCompleted = true;
        state.tpm.activationState = 'Ready';
        state.demoSession.tpmEnabled = false;
        delete (state.tpm as any).activationEndsAt;
        (state.tpm as any).activationGuidancePending = false;
        await addAudit('TPM_PRIMARY_PROMOTED_AFTER_PERSONAL_COOLING', 'Customer', tpAuditDetails(acceptedPrimary));
      } else if (primaryJustAccepted) {
        const seconds = Math.max(0, Number(state.demoSettings.activationCoolingSeconds) || 0);
        state.tpm.enabled = false;
        state.tpm.coolingCompleted = seconds === 0;
        state.tpm.activationState = seconds ? 'Cooling' : 'Ready';
        state.demoSession.tpmEnabled = false;
        if (seconds) {
          (state.tpm as any).activationEndsAt = Date.now() + seconds * 1000;
          (state.tpm as any).activationGuidancePending = false;
          await addAudit('TPM_COOLING_STARTED_AFTER_PRIMARY_ACCEPTANCE', 'System', tpAuditDetails(acceptedPrimary));
        } else {
          delete (state.tpm as any).activationEndsAt;
          (state.tpm as any).activationGuidancePending = true;
          (state.tpm as any).activationGuidanceAt = Date.now();
          await addAudit('TPM_ACTIVATION_GUIDANCE_SENT', 'System', tpAuditDetails(acceptedPrimary));
        }
      }
      if (tpmWasEnabled && !state.tpm.enabled) {
        await addAudit('TPM_SWITCHED_OFF', 'Customer');
        for (const request of state.approvalRequests) if (request.status === 'Pending approval') {
          request.status = 'Cancelled';
          const transaction = state.transactions.find((item) => item.id === request.transactionId);
          if (transaction) { transaction.status = 'Cancelled'; applyDemoBalanceEffect(state, transaction, 'release'); }
          await addAudit('TP_APPROVAL_CANCELLED_TPM_DISABLED', 'Customer', { requestId: request.id, transactionId: request.transactionId, paymentType: transaction?.paymentType || '—', amount: transaction?.amount || 0 });
        }
      }
      state.trustedPersons = incomingPeople.map((person: Record<string, any>, index: number) => ({ id: String(person.recordId || person.id), recordId: String(person.recordId || person.id), customerId: state.customer.id, name: String(person.name || '').slice(0, 80), mobile: String(person.phone || ''), email: `trusted${index + 1}@example.test`, relationship: String(person.relationship || 'Other'), role: person.role === 'Primary' ? 'Primary' : 'Alternate', status: person.status === 'Registered' ? 'Registered' : 'Pending acceptance', coolingEndsAt: Number(person.coolingEndsAt) || null, coolingCompleted: person.coolingCompleted === true, activationGuidancePending: person.activationGuidancePending === true, activationGuidanceAt: Number(person.activationGuidanceAt) || null, demoOnly: true }));
      if (!state.trustedPersons.some((person) => person.role === 'Primary' && person.status === 'Registered')) {
        state.tpm.enabled = false;
        state.tpm.coolingCompleted = false;
        state.tpm.activationState = 'OFF';
        delete (state.tpm as any).activationEndsAt;
        (state.tpm as any).activationGuidancePending = false;
        state.demoSession.tpmEnabled = false;
      }
      await saveState(state);
      json(res, 200, { ...state.demoSession, demoSettings: state.demoSettings }); return;
    }
    if (req.method === 'POST' && path === '/api/reset') {
      const state = seedState();
      await saveState(state);
      await writeFile(activeDemoUserId ? join(DATA_DIR, 'user-data', activeDemoUserId, 'audit-log.ndjson') : AUDIT_FILE, '', 'utf8');
      await writeFile(activeDemoUserId ? join(DATA_DIR, 'user-data', activeDemoUserId, 'transaction-log.ndjson') : TRANSACTION_FILE, '', 'utf8');
      await addAudit('DEMO_DATA_RESET', 'Demo operator');
      json(res, 200, state); return;
    }
    if (req.method === 'POST' && path === '/api/audit') {
      const input = await body(req);
      const event = String(input.event || '').slice(0, 500);
      if (!event) { json(res, 400, { error: 'An audit event is required.' }); return; }
      const entry = await addAudit(event, String(input.actor || 'Demo user').slice(0, 80), { paymentType: input.paymentType, amount: input.amount, transactionId: input.transactionId, requestId: input.requestId });
      json(res, 201, entry); return;
    }
    if (req.method === 'POST' && path === '/api/tpm/guidance-notice/read') {
      const state = await readState();
      (state.tpm as any).activationGuidancePending = false;
      await saveState(state);
      await addAudit('TPM_ACTIVATION_GUIDANCE_VIEWED', 'Trusted Person');
      json(res, 200, { read: true }); return;
    }
    if (req.method === 'POST' && path === '/api/tpm/activation') {
      const state = await expireApprovals(await readState());
      if (!(state.tpm.threshold > 0) || !state.tpm.channels.length || !state.trustedPersons.some((person) => person.role === 'Primary' && person.status === 'Registered')) { json(res, 400, { error: 'Add a registered Primary, threshold, and at least one channel before activation.' }); return; }
      if (state.tpm.coolingCompleted || state.tpm.activationState === 'Active' || state.tpm.enabled) {
        const wasActivatedBefore = state.tpm.activatedOnce === true;
        state.tpm.coolingCompleted = true;
        state.tpm.enabled = true;
        state.tpm.activationState = 'Active';
        state.tpm.activatedOnce = true;
        delete (state.tpm as any).activationEndsAt;
        state.demoSession.tpmEnabled = true;
        state.demoSession.updatedAt = Date.now();
        state.demoSession.updatedBy = 'customer-preview';
        await saveState(state);
        await addAudit(wasActivatedBefore ? 'TPM_REACTIVATED_AFTER_COOLING' : 'TPM_ACTIVATED', 'Customer');
        json(res, 200, state); return;
      }
      const seconds = Math.max(0, Number(state.demoSettings.activationCoolingSeconds) || 0);
      state.tpm.enabled = false;
      state.tpm.activationState = seconds ? 'Cooling' : 'Active';
      (state.tpm as any).activationEndsAt = Date.now() + seconds * 1000;
      if (!seconds) { state.tpm.enabled = true; state.tpm.coolingCompleted = true; state.tpm.activatedOnce = true; }
      state.demoSession.tpmEnabled = state.tpm.enabled;
      state.demoSession.updatedAt = Date.now();
      state.demoSession.updatedBy = 'backend-console';
      await saveState(state);
      await addAudit(seconds ? 'TPM_ACTIVATION_COOLING_STARTED' : 'TPM_ACTIVATED_AFTER_COOLING', 'Demo operator');
      json(res, 200, state); return;
    }
    if (req.method === 'POST' && path === '/api/transactions/record') {
      const input = await body(req);
      const state = await readState();
      const sourceReference = String(input.sourceReference || input.id || ('UI-' + Date.now()));
      const transaction = {
        id: String(input.id || sourceReference), sourceReference,
        occurredAt: String(input.occurredAt || new Date().toISOString()),
        paymentType: String(input.paymentType || 'Payment'), amount: Number(input.amount || 0),
        beneficiary: String(input.beneficiary || 'Beneficiary').slice(0, 100),
        status: String(input.status || 'Recorded').slice(0, 40),
        reason: String(input.reason || 'Recorded from the TrustFlow demo experience.').slice(0, 250),
        simulated: true, demoOnly: true,
      };
      const index = state.transactions.findIndex((item) => item.sourceReference === sourceReference);
      if (index >= 0) state.transactions[index] = { ...state.transactions[index], ...transaction };
      else state.transactions.unshift(transaction);
      let request = state.approvalRequests.find((item) => item.transactionId === transaction.id);
      if (transaction.status === 'Pending approval') {
        if (!request) {
          request = { id: 'REQ-' + sourceReference, transactionId: transaction.id, createdAt: Date.now(), expiresAt: Number(input.expiresAt) || Date.now() + state.demoSettings.approvalWindowSeconds * 1000, status: 'Pending approval' };
          state.approvalRequests.unshift(request);
        }
        await addAudit('TP_APPROVAL_REQUESTED', String(input.actor || 'System'), { paymentType: transaction.paymentType, amount: transaction.amount, transactionId: transaction.id, requestId: request.id });
      } else if (request && ['Approved','Rejected','Cancelled','Expired','Blocked'].includes(transaction.status)) {
        request.status = transaction.status;
      }
      await saveState(state);
      await appendTransaction(transaction);
      if (transaction.status === 'Pending approval') {
        const refs = { paymentType: transaction.paymentType, amount: transaction.amount, transactionId: transaction.id, requestId: request?.id };
        await addAudit('TRANSACTION_HELD_FOR_TP', 'System', refs);
        await addAudit('TP_PAYMENT_NOTIFICATION_SENT', 'System', refs);
      } else await addAudit('DEMO_TRANSACTION_' + transaction.status.toString().toUpperCase().replaceAll(' ', '_'), String(input.actor || 'Demo user'), { paymentType: transaction.paymentType, amount: transaction.amount, transactionId: transaction.id });
      json(res, 200, transaction); return;
    }
    if (req.method === 'POST' && path === '/api/transactions') {
      const input = await body(req);
      const state = await expireApprovals(await readState());
      const amount = Number(input.amount || 0);
      const paymentType = String(input.paymentType || 'UPI');
      const incoming = paymentType.startsWith('Incoming ');
      const rail = incoming ? paymentType.slice('Incoming '.length) : paymentType;
      const setup = ['New payment mandate', 'New UPI registration'].includes(paymentType);
      if ((!setup && (!Number.isFinite(amount) || amount <= 0)) || amount > 100000000) { json(res, 400, { error: 'Enter a valid positive amount for this fictional demo scenario.' }); return; }
      const transactionId = 'TF-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
      let result = 'Approved';
      let reason = incoming ? 'Fictional incoming credit recorded in the demo ledger.' : 'Saved demo controls permit this simulated transaction.';
      if (!incoming && state.stopSwitchActive) { result = 'Blocked'; reason = setup ? 'Stop Switch blocks creating new payment instructions or registering this account in a new UPI app.' : 'Stop Switch is active.'; }
      else if (!incoming && !setup && state.controls[rail] === false) { result = 'Blocked'; reason = rail + ' is switched off.'; }
      else if (!incoming && !setup && (rail === 'Debit card' || rail === 'Credit card')) {
        const cardKey = rail === 'Debit card' ? 'debit' : 'credit';
        const usage = String(input.cardUsage || 'POS');
        const region = String(input.cardRegion || 'Domestic');
        const cardSettings = state.demoSession.cardSettings?.[cardKey] || {};
        if (!cardSettings[usage]) { result = 'Blocked'; reason = cardKey + ' card ' + usage + ' control is switched off.'; }
        else if (!cardSettings[region]) { result = 'Blocked'; reason = cardKey + ' card ' + region.toLowerCase() + ' usage is switched off.'; }
      }
      const account = state.accounts[0];
      const paymentMethod = state.instruments.find((item) => item.type === rail && item.accountId === account?.id);
      const balance = state.balances.find((item) => item.kind === (rail === 'Credit card' ? 'credit-card' : 'deposit') && (!item.instrumentId || item.instrumentId === paymentMethod?.id));
      if (result === 'Approved' && !incoming && !setup && balance && Number(balance.availableBalance) < amount) { result = 'Blocked'; reason = rail === 'Credit card' ? 'Amount exceeds the available demo credit.' : 'Insufficient available demo balance.'; }
      const creditBalance = state.balances.find((item) => item.kind === 'credit-card');
      if (result === 'Approved' && paymentType === 'Credit-card repayment' && amount > Number(creditBalance?.ledgerBalance || 0)) { result = 'Blocked'; reason = 'Repayment exceeds the current credit-card outstanding.'; }
      if (result === 'Approved' && !incoming && !setup && state.tpm.enabled && state.tpm.channels.includes(rail) && amount > state.tpm.threshold) {
        const trustedPerson = state.trustedPersons.find((person) => person.role === 'Primary' && person.status === 'Registered');
        if (!trustedPerson) { result = 'Blocked'; reason = 'No registered Primary Trusted Person is available.'; }
        else result = 'Pending approval';
      }
      const transaction: Record<string, any> = { id: transactionId, occurredAt: new Date().toISOString(), customerId: state.customer.id, accountId: account?.id, accountNumber: account?.accountNumber, paymentMethodId: paymentMethod?.id, instrumentId: paymentMethod?.id, paymentType, direction: incoming ? 'credit' : 'debit', amount, currency: 'INR', beneficiary: String(input.beneficiary || (incoming ? 'Sending account' : 'Beneficiary')).slice(0, 100), details: String(input.details || '').slice(0, 120), reference: String(input.reference || '').slice(0, 60), cardUsage: String(input.cardUsage || ''), cardRegion: String(input.cardRegion || ''), result, status: result, reason, simulated: true, demoOnly: true };
      state.transactions.unshift(transaction);
      if (result === 'Pending approval') {
        const request = { id: 'REQ-' + Date.now(), transactionId, trustedPersonId: state.trustedPersons.find((person) => person.role === 'Primary' && person.status === 'Registered')?.id, createdAt: Date.now(), expiresAt: Date.now() + state.demoSettings.approvalWindowSeconds * 1000, status: 'Pending approval' };
        state.approvalRequests.unshift(request);
        applyDemoBalanceEffect(state, transaction, 'hold');
        await addAudit('TP_APPROVAL_REQUESTED', 'System', { paymentType, amount, transactionId, requestId: request.id, accountId: account?.id, accountNumber: account?.accountNumber });
      }
      else if (result === 'Approved' && amount > 0 && !setup) applyDemoBalanceEffect(state, transaction, 'settle');
      await saveState(state);
      await appendTransaction(transaction);
      const auditEvent = result === 'Pending approval' ? 'TRANSACTION_HELD_FOR_TP' : incoming && result === 'Approved' ? 'INCOMING_CREDIT_POSTED' : setup ? 'PAYMENT_SETUP_' + result.toUpperCase() : 'TRANSACTION_' + result.toUpperCase();
      await addAudit(auditEvent, 'System', { paymentType, amount, transactionId, accountId: account?.id, accountNumber: account?.accountNumber });
      if (result === 'Pending approval') {
        const request = state.approvalRequests.find((item) => item.transactionId === transactionId);
        await addAudit('TP_PAYMENT_NOTIFICATION_SENT', 'System', { paymentType, amount, transactionId, requestId: request?.id, accountId: account?.id, accountNumber: account?.accountNumber });
      }
      json(res, 201, { transaction, state: responseStateForOrigin(state, origin) }); return;
    }
    const approvalMatch = path.match(/^\/api\/approvals\/([^/]+)$/);
    if (req.method === 'POST' && approvalMatch) {
      const input = await body(req);
      const state = await expireApprovals(await readState());
      const request = state.approvalRequests.find((item) => item.id === decodeURIComponent(approvalMatch[1]));
      if (!request || request.status !== 'Pending approval') { json(res, 409, { error: 'This request is no longer pending.' }); return; }
      const decision = input.decision === 'Approved' ? 'Approved' : 'Rejected';
      request.status = decision;
      const transaction = state.transactions.find((item) => item.id === request.transactionId);
      if (transaction) { transaction.status = decision === 'Approved' && state.stopSwitchActive ? 'Blocked' : decision; transaction.result = transaction.status; applyDemoBalanceEffect(state, transaction, transaction.status === 'Approved' ? 'settle' : 'release'); }
      await saveState(state);
      if (transaction) await appendTransaction(transaction);
      await addAudit('TP_' + decision.toUpperCase(), 'Trusted Person', { paymentType: transaction?.paymentType || '—', amount: transaction?.amount || 0, requestId: request.id, transactionId: request.transactionId });
      json(res, 200, { request, transaction, state: responseStateForOrigin(state, origin) }); return;
    }
    json(res, 404, { error: 'Not found.' });
  } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'Invalid request.' }); }
}

export function demoBackendPlugin(): Plugin {
  let backend: Server | undefined;
  let requestQueue = Promise.resolve();
  return {
    name: 'trustflow-local-demo-backend',
    configureServer(vite) {
      backend = createServer((req, res) => {
        requestQueue = requestQueue.then(() => handler(req, res)).catch((error: unknown) => { console.error('[TrustFlow demo backend]', error); if (!res.headersSent) json(res, 500, { error: 'Local demo backend error.' }); });
      });
      backend.on('error', (error: NodeJS.ErrnoException) => console.error(`[TrustFlow demo backend] ${error.code === 'EADDRINUSE' ? `Port ${PORT} is already in use.` : error.message}`));
      backend.listen(PORT, HOST, () => console.log(`[TrustFlow demo backend] Local console and API: http://${HOST}:${PORT}`));
      vite.httpServer?.once('close', () => backend?.close());
    },
  };
}
