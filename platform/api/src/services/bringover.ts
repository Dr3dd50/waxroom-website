// Members and package holders who joined on GlossGenius. Its exports leave them out, so
// the owner enters each one from GlossGenius. Neither is charged here for what they've
// already paid there: a membership's first charge waits for its next billing day, and a
// package only gets the visits that are left.
import type { Store } from '../store/store';
import type { Client, Membership, Package } from '../types';
import { addDays, zoned, zonedToUtc } from '../lib/time';
import { HttpError, bad, nowIso } from '../lib/util';
import { payments } from './payments';
import { requireSwitched, withLock } from './switchover';

const isDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().startsWith(d);

/** Visits per service as entered: whole numbers, none above what the plan gives. */
function visits(input: unknown, items: { serviceId: string; quantity: number }[]) {
  const given = (input ?? {}) as Record<string, unknown>;
  if (Object.keys(given).some((k) => !items.some((i) => i.serviceId === k))) throw bad('That service isn’t part of this plan.');
  return Object.fromEntries(
    items.map((i) => {
      const n = given[i.serviceId];
      if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > i.quantity) throw bad(`Enter the visits left for each service, from 0 to ${i.quantity}.`);
      return [i.serviceId, n as number];
    }),
  );
}

export type BringMembership = { membershipId: string; nextBillingDay: string; visitsLeft: Record<string, number>; agreed: boolean };

export function bringMembership(store: Store, clientId: string, b: BringMembership) {
  return withLock(store, `bring|${clientId}`, async () => {
    await requireSwitched(store, 'Memberships here');
    const x = await store.get<Client>('clients', clientId);
    if (!x) throw new HttpError(404, 'Client not found.');
    const m = await store.get<Membership>('memberships', b.membershipId);
    if (!m) throw bad('Pick a membership.');
    if (x.membership && x.membership.status !== 'cancelled') throw bad(`${x.first} already has a membership here.`);
    const today = zoned(new Date()).day;
    // the plans are monthly, so the next bill is never more than a month or so away
    if (!isDay(b.nextBillingDay) || b.nextBillingDay <= today || b.nextBillingDay > addDays(today, 32)) throw bad('Enter their next GlossGenius billing day: a day after today, within a month.');
    const left = visits(b.visitsLeft, m.includes);
    if (b.agreed !== true) throw bad(`Ask ${x.first} first, then tick the box.`);
    if (!x.card) throw bad('Text the client a card link first (Add a card).');
    x.customerId ??= await payments.ensureCustomer(x);
    const firstCharge = zonedToUtc(b.nextBillingDay, 12 * 60);
    const sub = await payments.subscribe(x.customerId, x.card, m, false, { firstCharge, key: `bring-${x.id}-${m.id}-${b.nextBillingDay}-${x.card.paymentMethodId}` });
    if (!sub.active) throw new HttpError(402, `The membership didn’t start: ${sub.error ?? 'card declined'}.`);
    if (sub.priceId && !m.stripePriceId) await store.put('memberships', { ...m, stripePriceId: sub.priceId });
    x.membership = {
      membershipId: m.id,
      since: nowIso(),
      status: 'active',
      subscriptionId: sub.id,
      periodStart: nowIso(),
      usedBefore: Object.fromEntries(m.includes.map((i) => [i.serviceId, i.quantity - left[i.serviceId]])),
      firstChargeDay: b.nextBillingDay,
    };
    return store.put('clients', x);
  });
}

export type BringPackage = { packageId: string; visitsLeft: Record<string, number>; expiresDay: string | null };

/** No money moves, so this works before the switch too. */
export function bringPackage(store: Store, clientId: string, b: BringPackage) {
  return withLock(store, `bring|${clientId}`, async () => {
    const x = await store.get<Client>('clients', clientId);
    if (!x) throw new HttpError(404, 'Client not found.');
    const p = await store.get<Package>('packages', b.packageId);
    if (!p) throw bad('Pick a package.');
    const remaining = visits(b.visitsLeft, p.items);
    if (!Object.values(remaining).some((n) => n > 0)) throw bad('Enter at least one visit left.');
    if (b.expiresDay !== null && (!isDay(b.expiresDay) || b.expiresDay < zoned(new Date()).day)) throw bad('Enter the day the package expires, today or later.');
    // good through the end of that day
    const expiresAt = b.expiresDay ? zonedToUtc(addDays(b.expiresDay, 1), 0).toISOString() : null;
    x.packages = [...(x.packages ?? []), { packageId: p.id, boughtAt: nowIso(), expiresAt, remaining, broughtOver: true }];
    return store.put('clients', x);
  });
}

/** Take back a package entered by mistake. Ones paid for here stay. */
export function removeBroughtPackage(store: Store, clientId: string, boughtAt: string) {
  return withLock(store, `bring|${clientId}`, async () => {
    const x = await store.get<Client>('clients', clientId);
    const i = (x?.packages ?? []).findIndex((p) => p.broughtOver && p.boughtAt === boughtAt);
    if (!x || i === -1) throw new HttpError(404, 'That package wasn’t found.');
    x.packages!.splice(i, 1);
    return store.put('clients', x);
  });
}
