import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { addDays, money, useBoot } from '../ctx';
import { Drawer, PageHead, Pill, Stat } from '../ui';

type Pay = { id: string; at: string; clientName?: string; kind: string; amount: number; tip: number; method: string; status: string; simulated: boolean; staffId?: string; error?: string; refundable: number };
const KIND: Record<string, string> = { checkout: 'Checkout', deposit: 'Deposit', 'cancel-fee': 'Late-cancel fee', 'no-show-fee': 'No-show fee', membership: 'Membership', package: 'Package', refund: 'Refund' };

export function PaymentsView() {
  const boot = useBoot();
  const [days, setDays] = useState(7);
  const [list, setList] = useState<Pay[] | null>(null);
  const [refunding, setRefunding] = useState<Pay | null>(null);
  const load = useCallback(() => api<Pay[]>(`/payments?from=${addDays(boot.today, -days + 1)}`).then(setList), [days, boot.today]);
  useEffect(() => {
    setList(null);
    load();
  }, [load]);
  const paid = (list ?? []).filter((p) => p.status === 'paid');
  const sum = (f: (p: Pay) => boolean, field: 'amount' | 'tip' = 'amount') => paid.filter(f).reduce((n, p) => n + p[field], 0);
  const tipsBy = boot.staff.map((s) => ({ s, tips: sum((p) => p.staffId === s.id, 'tip') })).filter((x) => x.tips);

  return (
    <div className="page">
      <PageHead title="Payments" sub={boot.live.payments ? 'Through Stripe' : 'Simulated until Stripe is connected'}>
        <div className="seg seg--toggle">
          {[1, 7, 30].map((d) => (
            <button key={d} className={days === d ? 'is-on' : ''} onClick={() => setDays(d)}>
              {d === 1 ? 'Today' : `${d} days`}
            </button>
          ))}
        </div>
      </PageHead>
      <div className="stats stats--5">
        <Stat label="Services" value={money(sum((p) => p.kind === 'checkout' || p.kind === 'deposit'))} note={`${paid.filter((p) => p.kind === 'checkout').length} checkouts`} />
        <Stat label="Tips" value={money(sum(() => true, 'tip'))} note="owed to staff" />
        <Stat label="Memberships & packages" value={money(sum((p) => p.kind === 'membership' || p.kind === 'package'))} />
        <Stat label="Fees" value={money(sum((p) => p.kind.endsWith('fee')))} note="late cancels and no-shows" />
        <Stat label="Refunded" value={money(-sum((p) => p.kind === 'refund'))} note="not taken off the other totals" />
      </div>
      <div className="two two--wide">
        <section className="card-panel">
          <h2>Transactions</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Client</th>
                  <th>For</th>
                  <th>Amount</th>
                  <th>Tip</th>
                  <th>How</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {(list ?? []).slice(0, 200).map((p) => (
                  <tr key={p.id}>
                    <td>{new Date(p.at).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' })}</td>
                    <td>{p.clientName}</td>
                    <td>{KIND[p.kind] ?? p.kind}</td>
                    <td>{p.status === 'paid' ? (p.amount < 0 ? `−${money(-p.amount)}` : money(p.amount)) : <Pill tone="red">Failed</Pill>}</td>
                    <td>{p.tip ? money(p.tip) : '—'}</td>
                    <td>
                      {p.method}
                      {p.simulated && p.method === 'card' ? ' (sim)' : ''}
                    </td>
                    <td>
                      {p.refundable ? (
                        <button className="chip" onClick={() => setRefunding(p)}>
                          Refund
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card-panel">
          <h2>Tips by person</h2>
          <ul className="mini-list">
            {tipsBy.map(({ s, tips }) => (
              <li key={s.id}>
                <span>
                  <i className="dot" style={{ background: s.color }} />
                </span>
                <strong>{s.short}</strong>
                <small>{money(tips)}</small>
              </li>
            ))}
            {list && !tipsBy.length ? <li className="muted small">No tips in this period.</li> : null}
          </ul>
          <p className="muted small mt">Payouts to the bank and card fees are in the Stripe dashboard once it’s connected.</p>
        </section>
      </div>
      {refunding ? <RefundDrawer pay={refunding} onClose={() => setRefunding(null)} onDone={load} /> : null}
    </div>
  );
}

function RefundDrawer({ pay, onClose, onDone }: { pay: Pay; onClose: () => void; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState((pay.refundable / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cents = Math.round(Number(amount) * 100);
  const ok = cents > 0 && cents <= pay.refundable;
  return (
    <Drawer title={`Refund ${pay.clientName ?? 'client'}`} onClose={onClose}>
      <form
        className="drawer-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await api(`/payments/${encodeURIComponent(pay.id)}/refund`, { amount: cents });
            await onDone();
            onClose();
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <p className="small">
          {KIND[pay.kind]}: {money(pay.amount + pay.tip)}
          {pay.tip ? `, including a ${money(pay.tip)} tip` : ''}. Up to {money(pay.refundable)} can go back.
        </p>
        <label className="field">
          Amount ($)
          <input type="number" min="0.01" max={pay.refundable / 100} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <p className="muted small">{pay.method === 'card' ? 'It goes back to the card they paid with, and can take 5–10 days to show.' : 'This only records it: hand the money back yourself.'}</p>
        {error ? <p className="form-error">{error}</p> : null}
        <button className="btn btn--honey" disabled={busy || !ok}>
          {busy ? 'Refunding…' : ok ? `Refund ${money(cents)}` : 'Refund'}
        </button>
      </form>
    </Drawer>
  );
}
