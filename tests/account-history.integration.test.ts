import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { SqliteLedgerRepository } from '../src/adapters/sqlite/repository';
import { DomainError } from '../src/lib/errors';
import { migrate } from '../scripts/migrations.mjs';

function withRepo(run: (repo: SqliteLedgerRepository) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'my-ledger-history-'));
  const file = join(dir, 'test.sqlite');
  try {
    const db = new Database(file);
    db.pragma('foreign_keys = ON');
    migrate(db);
    db.close();
    run(new SqliteLedgerRepository(file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const isStatus = (status: number) => (error: unknown) => error instanceof DomainError && error.status === status;

/** Bank account with activity across October and November, opened 2026-10-01. */
function seed(repo: SqliteLedgerRepository) {
  const bank = repo.createAccount({ name: '생활비', type: 'bank', openingBalanceKrw: 0 });
  const savings = repo.createAccount({ name: '여행 적금', type: 'savings', openingBalanceKrw: 0 });
  const card = repo.createAccount({ name: '신용카드', type: 'card', openingBalanceKrw: 0 });
  const post = repo.postTransaction.bind(repo);
  post({ kind: 'income', accountId: bank.id, amountKrw: 1_000_000, category: '급여', occurredOn: '2026-10-25' });
  post({ kind: 'expense', accountId: bank.id, amountKrw: 30_000, category: '식비', occurredOn: '2026-10-28' });
  post({ kind: 'transfer', fromAccountId: bank.id, toAccountId: savings.id, amountKrw: 200_000, note: '적금', occurredOn: '2026-11-01' });
  post({ kind: 'expense', accountId: card.id, amountKrw: 50_000, occurredOn: '2026-11-03' });
  post({ kind: 'transfer', fromAccountId: bank.id, toAccountId: card.id, amountKrw: 50_000, note: '카드값', occurredOn: '2026-11-15' });
  const typo = post({ kind: 'expense', accountId: bank.id, amountKrw: 99_000, category: '쇼핑', occurredOn: '2026-11-20' });
  repo.cancelTransaction(typo.id);
  post({ kind: 'income', accountId: bank.id, amountKrw: 1_000_000, category: '급여', occurredOn: '2026-11-25' });
  post({ kind: 'expense', accountId: bank.id, amountKrw: 10_000, category: '식비', occurredOn: '2026-12-02' });
  return { bank, savings, card };
}

test('account history: all time, newest first, with a running balance after each row', () => withRepo((repo) => {
  const { bank } = seed(repo);
  const history = repo.getAccountHistory(bank.id);
  assert.equal(history.month, null);
  assert.equal(history.account.id, bank.id);
  assert.equal(history.openingBalanceKrw, 0);
  assert.equal(history.closingBalanceKrw, repo.listAccounts().find((a) => a.id === bank.id)!.balanceKrw);

  const dates = history.rows.map((r) => r.transaction.occurredOn);
  assert.deepEqual(dates, [...dates].sort().reverse(), 'newest first');
  assert.equal(history.rows[0].balanceAfterKrw, history.closingBalanceKrw);
  // Oldest row: 2026-10-25 salary into an empty account.
  const oldest = history.rows.at(-1)!;
  assert.deepEqual([oldest.transaction.occurredOn, oldest.deltaKrw, oldest.balanceAfterKrw], ['2026-10-25', 1_000_000, 1_000_000]);
  // Each row's balance = previous (older) balance + its own change.
  for (let i = 0; i < history.rows.length - 1; i++) {
    assert.equal(history.rows[i].balanceAfterKrw, history.rows[i + 1].balanceAfterKrw + history.rows[i].deltaKrw);
  }
}));

test('account history: a month has its own opening/closing balance and in/out totals', () => withRepo((repo) => {
  const { bank } = seed(repo);
  const nov = repo.getAccountHistory(bank.id, '2026-11');
  assert.equal(nov.month, '2026-11');
  assert.equal(nov.openingBalanceKrw, 970_000, 'balance at the end of October');
  assert.equal(nov.closingBalanceKrw, 1_720_000);
  assert.ok(nov.rows.every((r) => r.transaction.occurredOn.startsWith('2026-11')));
  // In 1,000,000 (salary); out 200,000 + 50,000. The cancelled 99,000 and its reversal are listed but not counted.
  assert.equal(nov.inflowKrw, 1_000_000);
  assert.equal(nov.outflowKrw, 250_000);
  assert.equal(nov.openingBalanceKrw + nov.inflowKrw - nov.outflowKrw, nov.closingBalanceKrw);
  assert.equal(nov.rows.filter((r) => r.transaction.reversedByTransactionId || r.transaction.reversesTransactionId).length, 2);

  const empty = repo.getAccountHistory(bank.id, '2026-09');
  assert.deepEqual([empty.openingBalanceKrw, empty.closingBalanceKrw, empty.rows.length], [0, 0, 0]);
  const later = repo.getAccountHistory(bank.id, '2027-01');
  assert.deepEqual([later.openingBalanceKrw, later.closingBalanceKrw, later.rows.length], [1_710_000, 1_710_000, 0]);
}));

test('account history: card shows the bill going up and being paid', () => withRepo((repo) => {
  const { card } = seed(repo);
  const nov = repo.getAccountHistory(card.id, '2026-11');
  assert.deepEqual(nov.rows.map((r) => [r.deltaKrw, r.balanceAfterKrw]), [[50_000, 0], [-50_000, -50_000]]);
  assert.equal(nov.closingBalanceKrw, 0);
}));

test('account history: archived accounts stay readable; unknown account and bad month are refused', () => withRepo((repo) => {
  const { savings, bank } = seed(repo);
  repo.postTransaction({ kind: 'transfer', fromAccountId: savings.id, toAccountId: bank.id, amountKrw: 200_000, occurredOn: '2026-12-03' });
  repo.archiveAccount(savings.id);
  const history = repo.getAccountHistory(savings.id);
  assert.equal(history.rows.length, 2);
  assert.equal(history.closingBalanceKrw, 0);
  assert.throws(() => repo.getAccountHistory('missing'), isStatus(404));
  assert.throws(() => repo.getAccountHistory(bank.id, '2026-13'), isStatus(400));
}));
