import type {SharedDocument} from './house-store';

type LedgerDay = { date: string; count: number; netCents: number };
type Ledger = {
  schemaVersion: number; source: string; dateBasis: string; propertyId: string; currency: string;
  period: string; from: string; through: string; confirmedAt: string; exportSha256: string;
  transactionCount: number; totalNetCents: number; days: LedgerDay[];
};
type Receipt = {amount: number; confirmedAt: string; revision: number};
const scopeFor = (property: string, period: string) => 'pnl-cloudbeds-payment-ledger:' + property + ':' + period;
export function paymentLedgerScopes(dates: string[], property: string) {
  return [...new Set(dates.map(date => scopeFor(property, date.slice(0, 7))))];
}

// Only complete, reconciled transaction-date exports can supply closed days.
export function paymentLedgerDays(dates: string[], docs: Map<string, SharedDocument>, property: string, now: Date) {
  const result = new Map<string, Receipt>();
  for (const scope of paymentLedgerScopes(dates, property)) {
    const doc = docs.get(scope);
    const ledger = doc?.state as Ledger | undefined;
    if (!doc || doc.scope !== scope || ledger?.schemaVersion !== 1 || ledger.source !== 'CLOUDBEDS_PAYMENT_LEDGER' ||
        ledger.dateBasis !== 'TRANSACTION_DATETIME_PROPERTY' || ledger.propertyId !== property || ledger.currency !== 'MXN' ||
        scopeFor(property, ledger.period) !== scope || !/^[a-f0-9]{64}$/.test(ledger.exportSha256) ||
        !Array.isArray(ledger.days) || !ledger.days.length || ledger.days.length > 31) continue;
    const start = Date.parse(ledger.from + 'T00:00:00Z');
    const end = Date.parse(ledger.through + 'T00:00:00Z');
    const at = Date.parse(ledger.confirmedAt);
    if (![start, end, at].every(Number.isFinite) || at > now.getTime() || at < end + 30 * 3600000 ||
        ledger.days.length !== 1 + (end - start) / 86400000) continue;
    let count = 0, netCents = 0;
    const complete = ledger.days.every((day, i) => {
      const expected = new Date(start + i * 86400000).toISOString().slice(0, 10);
      if (!day || day.date !== expected || !expected.startsWith(ledger.period + '-') || !Number.isSafeInteger(day.count) ||
          day.count < 0 || !Number.isSafeInteger(day.netCents) || (!day.count && day.netCents !== 0)) return false;
      count += day.count;
      netCents += day.netCents;
      return true;
    });
    if (!complete || ledger.from !== ledger.days[0].date || ledger.through !== ledger.days.at(-1)?.date ||
        count !== ledger.transactionCount || netCents !== ledger.totalNetCents) continue;
    for (const day of ledger.days) result.set(day.date, {amount: day.netCents / 100, confirmedAt: ledger.confirmedAt, revision: doc.revision});
  }
  return result;
}
