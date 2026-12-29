// Refunds the owner gives from the Payments page. Card money goes back through Stripe;
// a cash refund is handed over at the desk and only recorded here.
import type { Store } from '../store/store';
import type { Payment } from '../types';
import { HttpError, bad, money, nowIso, rid } from '../lib/util';
import { payments } from './payments';
import { requireSwitched, withLock } from './switchover';

/** Memberships and packages also carry visits, so those refunds aren't made from here. */
const REFUNDABLE: Payment['kind'][] = ['checkout', 'deposit', 'cancel-fee', 'no-show-fee'];

/** What can still go back on a payment, tip included. `all`: every payment, for earlier refunds of it. */
export function refundable(p: Payment, all: Payment[]) {
  if (p.status !== 'paid' || !REFUNDABLE.includes(p.kind)) return 0;
  // a deposit returned by a cancellation names the Stripe payment, not our record
  const back = all
    .filter((r) => r.kind === 'refund' && r.status === 'paid' && (r.refundOf ? r.refundOf === p.id : !!p.providerId && r.providerId === p.providerId))
    .reduce((n, r) => n - r.amount, 0);
  return Math.max(0, p.amount + p.tip - back);
}

export function refundPayment(store: Store, id: string, amount: number, by: string) {
  return withLock(store, `refund|${id}`, async () => {
    await requireSwitched(store, 'Refunds here');
    const p = await store.get<Payment>('payments', id);
    if (!p) throw new HttpError(404, 'Payment not found.');
    const left = refundable(p, await store.list<Payment>('payments'));
    if (!left) throw bad('There’s nothing left to refund on this payment.');
    if (!Number.isInteger(amount) || amount <= 0 || amount > left) throw bad(`Enter an amount up to ${money(left)}.`);
    if (p.method === 'card') await payments.refundExactly(p.providerId ?? '', amount, `refund-${p.id}-${left}-${amount}`);
    return store.put('payments', {
      id: `${nowIso()}_${rid(4)}`,
      at: nowIso(),
      clientId: p.clientId,
      appointmentId: p.appointmentId,
      kind: 'refund',
      amount: -amount,
      tip: 0,
      method: p.method,
      status: 'paid',
      providerId: p.providerId,
      simulated: p.simulated,
      refundOf: p.id,
      refundedBy: by,
    } satisfies Payment);
  });
}
