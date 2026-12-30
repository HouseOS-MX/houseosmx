import { birthdayCalendarDate } from '@/domain/birthday-activation';
import { terminalBirthdayStay } from '@/domain/booked-birthdays';
import type { CloudbedsStay } from './cloudbeds';
import type { GuestSignal } from './cloudbeds-guest-intelligence';
import type { DobQuality } from './cloudbeds-dob-snapshot';
import { readSharedDocumentFieldsMany } from './house-store';
import { LIVE_REFRESH_MS, LIVE_RETAIN_MS } from './live-source-policy';

export type ScreenPerson = {
  reservationID: string; guestID: string | null; name: string; birthDate: string | null;
  checkIn: string; checkOut: string; inHouse: boolean;
};
export type ScreeningSource = {
  people: ScreenPerson[]; today: string; asOf: string | null; fresh: boolean; complete: boolean; closed?: string[]; validUntil?: number;
};

const property = process.env.CLOUDBEDS_PROPERTY_ID || '8335835769864192';
const scope = (domain: string) => `canonical:${property}:${domain}`;
const fields = [
  'schemaVersion', 'domain', 'propertyId', 'serviceDate', 'source', 'syncedAt', 'data.asOf', 'data.date',
  'data.source', 'data.property.id', 'data.counts.inHouseGuests', 'data.arrivals', 'data.inHouse', 'data.departures',
  'data.returningHistoryPropertyID', 'data.guests',
  'date', 'horizonEnd', 'status', 'refreshSucceeded',
  'roster.guests', 'roster.quality', 'roster.membershipObservedAt', 'roster.excludedMembershipGuestKeys',
  'roster.departedGuestKeys', 'roster.verifiedMembershipGuestKeys', 'roster.evidence', 'roster.attemptStatus',
  'birthdays.guests', 'birthdays.quality', 'birthdays.membershipObservedAt', 'birthdays.evidence',
];
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const id = (value: unknown) => text(value) && !/^unknown$/i.test(text(value)) ? text(value) : null;
const named = (value: string) => value && !/^(?:guest(?: [0-9]+)?|unknown|no name|n\/a|not provided)$/i.test(value);
const state = (value: unknown) => text(value).toLowerCase().replace(/[- ]/g, '_');
const current = (value: unknown) => ['checked_in', 'in_house', 'inhouse'].includes(state(value));
const expected = (value: unknown) => ['confirmed', 'not_confirmed', 'not_checked_in'].includes(state(value));
const terminal = (value: unknown) => terminalBirthdayStay(state(value)) || state(value) === 'noshow';
function day(value: unknown) {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T| |$)/.exec(text(value));
  if (!match || !Number.isFinite(Date.parse(match[1]))) return '';
  return new Date(match[1]).toISOString().slice(0, 10) === match[1] ? match[1] : '';
}
const keyFor = (reservationID: string, guestID: string) => JSON.stringify([reservationID, 'g:' + guestID]);
const strings = (value: unknown) => new Set<string>(Array.isArray(value) ? value : []);

/** Saved PMS documents only. The horizon slice contains all observed members, not just birthdays.
 * Never use DOB enrichment, a cache write or the wall clock as evidence of current membership. */
export async function screeningSource(now: Date, mode?: 'solo-return'): Promise<ScreeningSource> {
  const today = birthdayCalendarDate(now.toISOString());
  const end = new Date(Date.parse(today) + 6 * 86400000).toISOString().slice(0, 10);
  const documents = await readSharedDocumentFieldsMany(
    ['pms-today', 'guests-current-v5', 'guest-dob-current-v1'].map(scope), fields,
  );
  function read(domain: string) {
    const doc = documents.get(scope(domain));
    const s = doc?.state as Record<string, unknown> | undefined;
    if (doc?.scope !== scope(domain) || !Number.isSafeInteger(doc.revision) || doc.revision < 1 || s?.schemaVersion !== 1) return null;
    if (domain === 'guest-dob-current-v1') return s.date === today ? s : null;
    if (s.domain !== domain || s.propertyId !== property || s.serviceDate !== today || s.source !== 'CLOUDBEDS_PMS'
      || s['data.date'] !== today || s.syncedAt !== s['data.asOf']) return null;
    if (domain === 'pms-today') return s['data.property.id'] === property && s['data.source'] === 'cloudbeds' ? s : null;
    return s['data.source'] === 'CLOUDBEDS_PMS' && s['data.returningHistoryPropertyID'] === property ? s : null;
  }
  const pms = read('pms-today'), dob = read('guest-dob-current-v1'), profiles = read('guests-current-v5');
  const times: number[] = [], deadlines: number[] = [];
  let fresh = true;
  let complete = dob?.status === 'COMPLETE' && dob.horizonEnd === end;
  function usable(stamp: unknown, limit: number, optional = false) {
    const at = Date.parse(text(stamp)), age = now.getTime() - at;
    if (!Number.isFinite(age) || age < 0 || age > LIVE_RETAIN_MS || (optional && age > limit)) {
      if (!optional) fresh = false;
      return false;
    }
    times.push(at); deadlines.push(at + limit);
    if (age > limit) fresh = false;
    return true;
  }
  const hasToday = usable(pms?.syncedAt, LIVE_REFRESH_MS);
  if (!dob || !['PARTIAL','COMPLETE'].includes(text(dob.status)) || dob.refreshSucceeded === false || dob.refreshSucceeded === 0 || dob['roster.attemptStatus'] === 'FAILED') fresh = false;
  function rows<T>(value: unknown): T[] {
    if (!Array.isArray(value)) { complete = false; return []; }
    return value as T[];
  }
  const stays = new Map<string, CloudbedsStay>();
  const closed = new Set<string>();
  if (hasToday) {
    for (const stay of rows<CloudbedsStay>(pms?.['data.departures'])) {
      const rid = id(stay?.reservationID);
      if (rid && terminal(stay.sourceStatus ?? stay.status)) closed.add(rid);
      else if (!rid || terminal(stay.status)) complete = false;
    }
    for (const stay of [...rows<CloudbedsStay>(pms?.['data.arrivals']), ...rows<CloudbedsStay>(pms?.['data.inHouse'])]) {
      const rid = id(stay?.reservationID);
      if (!rid) { complete = false; continue; }
      if (terminal(stay.sourceStatus ?? stay.status)) { closed.add(rid); continue; }
      if (!current(stay.status) && !expected(stay.status)) { complete = false; continue; }
      stays.set(rid, stay);
    }
  }

  // Only reservation-level terminal evidence can release a whole stay.
  // Never do so for a departed companion or a disappearance from an incomplete feed.
  const contradictoryStays = mode === 'solo-return' ? new Set(closed) : undefined;
  const closedBookings = [...closed].filter(rid => !stays.has(rid)).sort();
  for (const rid of stays.keys()) {
    if (closed.delete(rid)) complete = false;
  }
  const hasMembership = hasToday && Array.isArray(pms?.['data.inHouse']) && Array.isArray(pms?.['data.arrivals']);
  const excluded = strings(dob?.['roster.excludedMembershipGuestKeys']);
  const departed = strings(dob?.['roster.departedGuestKeys']);
  const verified = strings(dob?.['roster.verifiedMembershipGuestKeys']);
  const people = new Map<string, ScreenPerson>();
  const conflict = new Set<string>();
  const candidates: GuestSignal[] = [];
  const withdrawn = new Set<string>();
  for (const part of ['roster', 'birthdays']) {
    const quality = dob?.[part + '.quality'] as DobQuality | undefined;
    if (!quality?.populationComplete || quality.status !== 'COMPLETE') complete = false;
    if (!usable(dob?.[part + '.membershipObservedAt'], 10 * 60000)) continue;
    const guests = rows<GuestSignal>(dob?.[part + '.guests']);
    if (quality?.observedPopulation !== guests.length) complete = false;
    for (const [k, evidence] of Object.entries(dob?.[part + '.evidence'] ?? {})) {
      if (evidence === 'DOB_ABSENT_CONFIRMED') withdrawn.add(k);
    }
    candidates.push(...guests);
  }
  // The canonical arrivals feed can recover individual members missing from a group booking.
  if (profiles && usable(profiles.syncedAt, LIVE_REFRESH_MS, true)) {
    candidates.push(...rows<GuestSignal>(profiles['data.guests']).filter(g => stays.has(g?.reservationID)));
  }
  for (const g of candidates) {
    if (!terminal(g?.status)) continue;
    if (id(g.guestID)) excluded.add(keyFor(g.reservationID, g.guestID!));
    else closed.add(g.reservationID);
  }
  for (const g of candidates) {
    const rid = id(g?.reservationID);
    if (!rid) { complete = false; continue; }
    if (closed.has(rid) || terminal(g.status)) continue;
    const gid = id(g.guestID), key = gid ? keyFor(rid, gid) : '';
    if (excluded.has(key) || (current(g.status) && departed.has('g:' + gid))) continue;
    const checkIn = day(g.checkIn), checkOut = day(g.checkOut);
    if (!checkIn || !checkOut || checkOut < checkIn) { complete = false; continue; }
    if (checkOut < today || checkIn > end) continue;
    const stay = stays.get(rid);
    if (!current(g.status) && !expected(g.status)) { complete = false; continue; }
    // A newer Today list can omit a cancelled reservation entirely.
    if (hasMembership && !stay && (checkIn === today || current(g.status))) { complete = false; continue; }
    if (stay && (day(stay.checkIn) !== checkIn || day(stay.checkOut) !== checkOut)) { complete = false; continue; }
    // A verified, newer single-guest check-in can supersede an earlier arrival
    // snapshot. A group check-in cannot establish every companion's presence.
    const solo = stay?.guestCount === 1 && stay.guestCountEstimated === false;
    const memberConfirmed = verified.has(key);
    const newerStay = Date.parse(text(pms?.syncedAt)) >= Date.parse(text(dob?.['birthdays.membershipObservedAt']));
    const inHouse = current(g.status) && (solo || memberConfirmed) && (!stay || current(stay.status))
      || solo && current(stay.status) && state(g.status) !== 'not_checked_in' && newerStay;
    if (current(g.status) && !inHouse) complete = false;
    if (inHouse && checkIn > today) { complete = false; continue; }
    const name = text(g.guestName);
    if (!named(name)) { complete = false; continue; }
    // A reservation label is at most a manual-review lead. Never give it a profile's DOB.
    const identified = gid && gid !== rid ? gid : null;
    const birth = day(g.birthDate);
    const birthDate = identified && birth && birth <= today && !withdrawn.has('g:' + identified) ? birth : null;
    const k = identified ? key : JSON.stringify([rid, null, name]);
    const prior = people.get(k);
    if (prior && (prior.name !== name || prior.checkIn !== checkIn || prior.checkOut !== checkOut
      || (prior.birthDate && birthDate && prior.birthDate !== birthDate))) {
      conflict.add(k);
      complete = false;
    }
    people.set(k, { reservationID: rid, guestID: identified, name: prior?.name ?? name,
      birthDate: conflict.has(k) ? null : prior?.birthDate ?? birthDate, checkIn, checkOut, inHouse: !!prior?.inHouse || inHouse });
  }

  const observed = new Set(candidates.map(g => g?.reservationID));
  const counts = new Map<string, number>();
  for (const person of people.values()) {
    if (person.guestID) counts.set(person.reservationID, (counts.get(person.reservationID) ?? 0) + 1);
    if (!person.birthDate || !person.guestID) complete = false;
  }
  for (const [rid, stay] of stays) {
    if (closed.has(rid)) continue;
    if (stay.guestCountEstimated !== false || !Number.isSafeInteger(stay.guestCount) || counts.get(rid) !== stay.guestCount) complete = false;
    if (observed.has(rid)) continue;
    const name = text(stay.guestName), checkIn = day(stay.checkIn), checkOut = day(stay.checkOut);
    if (!named(name) || !checkIn || !checkOut || checkIn > today || checkOut < today) continue;
    people.set(JSON.stringify([rid, null, name]), { reservationID: rid, guestID: null, name, birthDate: null,
      checkIn, checkOut, inHouse: current(stay.status) && stay.guestCount === 1 && stay.guestCountEstimated === false });
  }
  const result = [...people.values()].filter(g => {
    if (mode !== 'solo-return') return g.guestID || !counts.has(g.reservationID);
    const stay = stays.get(g.reservationID);
    return !!g.guestID && g.inHouse && !contradictoryStays?.has(g.reservationID) && current(stay?.status) && stay?.guestCount === 1 && stay.guestCountEstimated === false
      && counts.get(g.reservationID) === 1 && !conflict.has(keyFor(g.reservationID, g.guestID));
  });
  if (result.filter(g => g.inHouse).length !== pms?.['data.counts.inHouseGuests']) complete = false;
  result.sort((a, b) => a.checkIn.localeCompare(b.checkIn) || a.reservationID.localeCompare(b.reservationID)
    || (a.guestID ?? '').localeCompare(b.guestID ?? '') || a.name.localeCompare(b.name));
  return { people: result, today, ...(fresh && deadlines.length ? { validUntil: Math.min(...deadlines) } : {}), asOf: times.length ? new Date(Math.min(...times)).toISOString() : null, fresh, complete: fresh && complete, ...(fresh && closedBookings.length ? {closed: closedBookings} : {}) };
}
