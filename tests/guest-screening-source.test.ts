import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screeningSource } from '@/server/guest-screening-source';

const { batch } = vi.hoisted(() => ({ batch: vi.fn() }));
vi.mock('@/server/house-store', () => ({ readSharedDocumentFieldsMany: batch }));

const now = new Date('2027-01-01T04:03:00Z');
const propertyId = process.env.CLOUDBEDS_PROPERTY_ID || '8335835769864192';
const today = '2026-12-31', tomorrow = '2027-01-01', end = '2027-01-06';
const at = (minutes: number) => new Date(+now - minutes * 60000).toISOString();
const guest = (reservationID: string, guestID: string | null, extra: Record<string, unknown> = {}) => ({
  reservationID, guestID, guestName: 'Demo Guest', checkIn: today, checkOut: tomorrow, status: 'confirmed',
  birthDate: '2000-02-29', balance: 123, guestEmail: 'demo@example.invalid', ...extra,
});
const a = guest('A', '1'), b = guest('A', '2'), c = guest('C', '3', { status: 'checked_in', checkIn: '2026-12-27' });
const future = guest('D', '4', { checkIn: end, checkOut: '2027-01-07' });
const stay = (g: typeof a, guestCount: number) => ({
  guestName: g.guestName, reservationID: g.reservationID, status: g.status,
  checkIn: g.checkIn, checkOut: g.checkOut, guestCount, guestCountEstimated: false,
});
const slice = (guests: unknown[]) => ({
  guests, membershipObservedAt: at(2), quality: { status: 'COMPLETE', populationComplete: true, observedPopulation: guests.length },
  upcomingBirthdays: [], evidence: {}, excludedMembershipGuestKeys: [] as string[], departedGuestKeys: [] as string[],
});
function fixture() {
  const envelope = (domain: string) => ({ schemaVersion: 1, propertyId, serviceDate: today, source: 'CLOUDBEDS_PMS', syncedAt: at(1), domain });
  const pms = { ...envelope('pms-today'), data: { property: { id: propertyId }, date: today, asOf: at(1), source: 'cloudbeds',
    arrivals: [stay(a, 2)], inHouse: [stay(c, 1)], departures: [] as unknown[], counts: { inHouseGuests: 1 } } };
  const dob = { schemaVersion: 1, status: 'COMPLETE', lastAttemptAt: at(1), date: today, horizonEnd: end,
    roster: slice([c]), birthdays: slice([b, future, c, a]) };
  const profiles = { ...envelope('guests-current-v5'), data: { asOf: at(1), source: 'CLOUDBEDS_PMS', date: today,
    returningHistoryPropertyID: propertyId, guests: [] as unknown[] } };
  const docs: Record<string, unknown> = { 'pms-today': pms, 'guest-dob-current-v1': dob, 'guests-current-v5': profiles };
  batch.mockImplementation(async (scopes: string[], fields: string[]) => new Map(scopes.flatMap(scope => {
    const doc = docs[scope.split(':').pop()!];
    if (!doc) return [];
    const state = Object.fromEntries(fields.map(f => [f, f.split('.').reduce((s: any, k) => s?.[k], doc) ?? null]));
    return [[scope, { scope, revision: 1, state }]];
  })));
  return { pms, dob, profiles, docs };
}

describe('saved guest screening source', () => {
  beforeEach(() => { batch.mockReset(); });
  it('projects group members once, including non-birthdays, on the CDMX calendar through day seven only', async () => {
    const { dob } = fixture();
    dob.birthdays = slice([...dob.birthdays.guests, guest('E', '5', {checkIn: '2027-01-07', checkOut: '2027-01-08'})]);
    const result = await screeningSource(now);
    expect(batch).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ today, asOf: at(2), complete: true, fresh: true });
    expect(result.people.map(p => p.guestID)).toEqual(['3', '1', '2', '4']);
    expect(result.people[0]).toEqual({ name: c.guestName, guestID: '3', reservationID: 'C', inHouse: true,
      checkIn: '2026-12-27', checkOut: tomorrow, birthDate: '2000-02-29' });
    expect(JSON.stringify(result)).not.toMatch(/balance|example.invalid/);
    dob.birthdays.guests.reverse();
    expect(await screeningSource(now)).toEqual(result);
  });
  it('keeps known matches if profiles are missing and fills gaps only with matching arrival profiles', async () => {
    const { dob, profiles } = fixture();
    dob.birthdays = slice([a, c, future]);
    expect(await screeningSource(now)).toMatchObject({ fresh: true, complete: false });
    profiles.data.guests = [b, guest('X', '9')];
    const result = await screeningSource(now);
    expect(result.complete).toBe(true);
    expect(result.people.map(p => p.guestID)).toEqual(['3','1','2','4']);
  });
  it('keeps a bare booking as a manual lead and never gives it a guest ID or DOB', async () => {
    const { dob } = fixture();
    dob.birthdays = slice([c, future]);
    const result = await screeningSource(now);
    expect(result.complete).toBe(false);
    expect(result.people.find(p => p.reservationID === 'A')).toMatchObject({ name: 'Demo Guest', guestID: null, birthDate: null });
    dob.birthdays = slice([guest('A','A'), c, future]);
    expect((await screeningSource(now)).people.find(p => p.reservationID === 'A')).toMatchObject({ guestID: null, birthDate: null });
  });
  it('never promotes a missing, invalid, withdrawn or conflicting DOB', async () => {
    const { dob } = fixture();
    dob.roster.evidence = { 'g:3': 'DOB_ABSENT_CONFIRMED' };
    dob.birthdays = slice([guest('A','1',{ birthDate: null }), guest('A','2',{ birthDate: '2001-02-29' }),
      c, future, { ...future, birthDate: '1997-03-01' }]);
    const result = await screeningSource(now);
    expect(result.complete).toBe(false);
    expect(result.people.map(p => p.birthDate)).toEqual([null, null, null, null]);
  });
  it.each(['cancelled', 'no_show', 'checked-out'])('excludes %s reservations and individual departed guests', async status => {
    const { dob, pms } = fixture();
    pms.data.inHouse = []; pms.data.departures = [{ ...c, status }];
    dob.birthdays = slice([a, b, c, future, { ...future, status }]);
    dob.roster.excludedMembershipGuestKeys = [JSON.stringify(['A', 'g:2'])];
    expect((await screeningSource(now)).people.map(p => p.guestID)).toEqual(['1']);
  });
  it('does not resurrect arrivals removed from Today or withdrawn roster members', async () => {
    const { dob, pms } = fixture();
    pms.data.arrivals = [];
    dob.roster.departedGuestKeys = ['g:3'];
    const result = await screeningSource(now);
    expect(result.complete).toBe(false);
    expect(result.people.map(p => p.guestID)).toEqual(['4']);
  });
  it('returns only fresh, uncontradicted reservation-level checkouts as releases', async () => {
    const { pms, dob } = fixture();
    dob.status = 'PARTIAL';
    pms.data.departures = [
      { reservationID: 'closed', status: 'checked_out' },
      { reservationID: 'derived', status: 'checked_out', sourceStatus: 'checked_in' },
      { reservationID: 'C', status: 'checked_out' },
    ];
    dob.roster.excludedMembershipGuestKeys = [JSON.stringify(['A', 'g:1'])];
    expect(await screeningSource(now)).toMatchObject({ complete: false, fresh: true, closed: ['closed'] });
    pms.data.asOf = pms.syncedAt = at(6);
    expect((await screeningSource(now)).closed).toBeUndefined();
  });
  it('recognizes a newer check-in without treating every companion as checked in', async () => {
    const { pms, dob } = fixture();
    pms.data.inHouse.push({ ...stay(a, 2), status: 'checked_in' });
    expect((await screeningSource(now)).people.filter(p => p.inHouse).map(g => g.guestID)).toEqual(['3']);
    pms.data.inHouse[1].guestCount = 1;
    dob.birthdays = slice([a, c, future]);
    expect((await screeningSource(now)).people.filter(p => p.inHouse).map(g => g.guestID)).toEqual(['3', '1']);
  });
  it('requires member-level evidence before inheriting a group check-in', async () => {
    const { pms, dob, profiles } = fixture();
    pms.data.inHouse.push({ ...stay(a, 2), status: 'checked_in' });
    profiles.data.guests = [a, b].map(g => ({ ...g, status: 'checked_in' }));
    Object.assign(dob.roster, { verifiedMembershipGuestKeys: [JSON.stringify(['A', 'g:1'])] });
    const result = await screeningSource(now);
    expect(result.people.filter(p => p.inHouse).map(g => g.guestID)).toEqual(['3', '1']);
    expect(result.complete).toBe(false);
  });
  it('keeps individual observations when the PMS arrivals list itself is missing', async () => {
    const { pms } = fixture();
    Object.assign(pms.data, { arrivals: null });
    const result = await screeningSource(now);
    expect(result.complete).toBe(false);
    expect(result.people.map(p => p.guestID)).toEqual(['3', '1', '2', '4']);
  });
  it('flags partial coverage while preserving identified members', async () => {
    const { dob } = fixture();
    dob.status = 'PARTIAL';
    dob.birthdays.quality.populationComplete = false;
    const result = await screeningSource(now);
    expect(result).toMatchObject({ complete: false, fresh: true });
    expect(result.people).toHaveLength(4);
  });
  it('uses membership observation times, never the latest attempt, and drops expired or future evidence', async () => {
    const { dob } = fixture();
    dob.birthdays.membershipObservedAt = at(12);
    expect(await screeningSource(now)).toMatchObject({ asOf: at(12), fresh: false, complete: false });
    for (const age of [16, -1]) {
      dob.birthdays.membershipObservedAt = at(age);
      const result = await screeningSource(now);
      expect(result.fresh).toBe(false);
      expect(result.people.some(g => g.guestID === '4')).toBe(false);
    }
  });
  it('rejects mismatched properties, service dates and missing sources', async () => {
    const { dob, pms, profiles } = fixture();
    pms.data.property.id = 'other';
    profiles.propertyId = 'other';
    profiles.data.guests = [a];
    dob.date = tomorrow;
    expect(await screeningSource(now)).toEqual({ today, asOf: null, fresh: false, complete: false, people: [] });
    batch.mockResolvedValue(new Map());
    expect(await screeningSource(now)).toEqual({ today, asOf: null, fresh: false, complete: false, people: [] });
    batch.mockRejectedValue(Error('storage offline'));
    await expect(screeningSource(now)).rejects.toThrow('storage offline');
  });
});

it('uses only unambiguous solo, current check-ins for guest returns without changing ordinary screening', async () => {
  const {pms, profiles} = fixture();
  expect((await screeningSource(now, 'solo-return')).people.map(p => p.guestID)).toEqual(['3']);
  pms.data.inHouse[0].guestCountEstimated = true;
  expect((await screeningSource(now, 'solo-return')).people).toEqual([]);
  pms.data.inHouse[0].guestCountEstimated = false;
  pms.data.inHouse[0].guestCount = 2;
  expect((await screeningSource(now, 'solo-return')).people).toEqual([]);
  pms.data.inHouse[0].guestCount = 1;
  profiles.data.guests = [{...c, guestName: 'Another guest'}];
  expect((await screeningSource(now, 'solo-return')).people).toEqual([]);
  profiles.data.guests = [];
  pms.data.departures = [{...stay(c, 1),status: 'checked_out'}];
  expect((await screeningSource(now, 'solo-return')).people).toEqual([]);
  expect((await screeningSource(now)).people.length).toBeGreaterThan(1);
});
