'use client';

import { useEffect, useState } from 'react';
import type { AccountHistory, AccountHistoryRow } from '@/domain/models';
import { kstMonth } from '@/domain/money';
import { jsonRequest, kindLabel, monthLabel, shiftMonth, typeLabel, won } from './ui';

type Props = {
  accountId: string;
  /** Bumped by the parent after any change so this view reloads. */
  refreshKey: number;
  onBack: () => void;
};

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${won(Math.abs(n))}`;

/** Where the money came from / went: the other accounts in the transaction, else its category or kind. */
function counterpart(row: AccountHistoryRow, accountId: string): string {
  const others = (row.transaction.entries ?? []).filter((e) => e.accountId !== accountId).map((e) => e.accountName);
  if (others.length) return `${row.deltaKrw < 0 ? '→' : '←'} ${others.join(', ')}`;
  return row.transaction.category || kindLabel[row.transaction.kind];
}

/** One account's history: month (or all time) totals and each transaction with the balance after it. */
export default function AccountHistoryView({ accountId, refreshKey, onBack }: Props) {
  const [month, setMonth] = useState<string | null>(kstMonth);
  const [history, setHistory] = useState<AccountHistory | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stale = false;
    const query = month ? `?month=${month}` : '';
    jsonRequest<{ history: AccountHistory }>(`/api/accounts/${encodeURIComponent(accountId)}/history${query}`)
      .then((r) => { if (!stale) { setHistory(r.history); setError(''); } })
      .catch((e: Error) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [accountId, month, refreshKey]);

  const account = history?.account;

  return <>
    <section className="panel">
      <button className="btn small secondary" type="button" onClick={onBack}>← 계좌 목록</button>
      <div className="list-row" style={{ borderTop: 0, paddingBottom: 0 }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: '6px 0 4px' }}>{account?.name ?? '계좌 내역'}</h2>
          {account && <div className="list-sub"><span className={`badge ${account.type === 'prepaid' || account.type === 'card' ? account.type : ''}`}>{typeLabel[account.type]}</span>{account.archivedAt ? ' 보관됨' : ''}</div>}
        </div>
        {account && <div style={{ textAlign: 'right' }}><div className="list-sub">현재 잔액</div><div className="money">{won(account.balanceKrw)}</div></div>}
      </div>
    </section>

    {error && <div className="message error" role="alert">{error}</div>}

    <section className="panel month-nav" aria-label="기간 선택">
      {month
        ? <>
          <button className="btn small secondary" type="button" aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}>◀</button>
          <h2 style={{ margin: 0 }}>{monthLabel(month)}</h2>
          <div className="account-actions" style={{ marginTop: 0 }}>
            <button className="btn small secondary" type="button" onClick={() => setMonth(null)}>전체 기간</button>
            <button className="btn small secondary" type="button" aria-label="다음 달" onClick={() => setMonth(shiftMonth(month, 1))}>▶</button>
          </div>
        </>
        : <>
          <h2 style={{ margin: 0 }}>전체 기간</h2>
          <button className="btn small secondary" type="button" onClick={() => setMonth(kstMonth())}>월별 보기</button>
        </>}
    </section>

    {history && <section className="stat-grid" aria-label="기간 요약">
      {month && <div className="stat"><div className="label">기초 잔액</div><div className="value">{won(history.openingBalanceKrw)}</div></div>}
      <div className="stat"><div className="label">들어온 돈</div><div className="value">{won(history.inflowKrw)}</div></div>
      <div className="stat"><div className="label">나간 돈</div><div className="value">{won(history.outflowKrw)}</div></div>
      <div className="stat"><div className="label">{month ? '기말 잔액' : '현재 잔액'}</div><div className="value">{won(history.closingBalanceKrw)}</div></div>
    </section>}

    <section className="panel">
      <h2>거래 {history ? `${history.rows.length}건` : ''}</h2>
      {history?.rows.length === 0 && <div className="empty">{month ? '이 달에는 이 계좌의 거래가 없습니다.' : '거래가 없습니다.'}</div>}
      {history?.rows.map((row) => {
        const t = row.transaction;
        const cancelled = !!t.reversedByTransactionId;
        const isReversal = !!t.reversesTransactionId;
        return <div key={t.id} className={`list-row ${cancelled ? 'cancelled' : ''}`}>
          <div style={{ minWidth: 0 }}>
            <div className="list-name">{t.note || t.category || kindLabel[t.kind]}</div>
            <div className="list-sub">{t.occurredOn} · {counterpart(row, accountId)}
              {cancelled && <> <span className="badge cancelled">취소됨</span></>}
              {isReversal && <> <span className="badge reversal">취소 기록</span></>}
            </div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div className={`money ${row.deltaKrw > 0 ? 'amount-in' : ''}`}>{signed(row.deltaKrw)}</div>
            <div className="list-sub">잔액 {won(row.balanceAfterKrw)}</div>
          </div>
        </div>;
      })}
      <div className="panel-note" style={{ marginTop: 12 }}>잔액은 거래 날짜 순으로 계산합니다. 취소한 거래와 취소 기록은 목록에는 남지만 들어온 돈·나간 돈 합계에서는 빠집니다. 수정·취소는 월별 내역 탭에서 할 수 있습니다.</div>
    </section>
  </>;
}
