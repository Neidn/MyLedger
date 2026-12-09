import type {
  Account, AccountHistory, AccountType, Dashboard, MonthlyReport, Replenishment, Transaction, TransactionAmendment, TransactionCommand, TransactionFilter,
} from './models';
import type { CategorizedKind } from './categories';

/** DB-agnostic repository contract. Neither routes nor domain import SQLite/pg. */
export interface LedgerRepository {
  listAccounts(): Account[];
  createAccount(input: { name: string; type: AccountType; openingBalanceKrw: number }): Account;
  renameAccount(id: string, name: string): Account;
  /** Requires a zero balance and no outstanding replenishment owed to the account. */
  archiveAccount(id: string): Account;
  unarchiveAccount(id: string): Account;
  /** Only for accounts with nothing but their opening balance (created by mistake). */
  deleteAccount(id: string): void;
  postTransaction(command: TransactionCommand, idempotencyKey?: string): Transaction;
  listTransactions(filter?: TransactionFilter): Transaction[];
  getMonthlyReport(month: string): MonthlyReport;
  /** One account's transactions with running balance; whole history, or one 'YYYY-MM'. Archived accounts included. */
  getAccountHistory(accountId: string, month?: string): AccountHistory;
  /** Categories in use, most used first — for input suggestions; optionally only income or spending. */
  listCategories(kind?: CategorizedKind): string[];
  /** Records a reversal (same kind, negated entries, original date). Returns the reversal. */
  cancelTransaction(id: string, idempotencyKey?: string): Transaction;
  /** Reverses the original and posts a corrected copy atomically. Returns the replacement. */
  amendTransaction(id: string, changes: TransactionAmendment, idempotencyKey?: string): Transaction;
  listReplenishments(): Replenishment[];
  repayReplenishment(id: string, input: { fromAccountId: string; amountKrw: number; occurredOn?: string }, idempotencyKey?: string): Transaction;
  getDashboard(): Dashboard;
  checkHealth(): boolean;
}
