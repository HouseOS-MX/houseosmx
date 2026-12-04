export const GUEST_JOURNEYS_DOMAIN = 'guest-journeys-rolling-30-v1';
export const GUEST_JOURNEYS_SOURCE = 'CLOUDBEDS_GUEST_JOURNEYS_REPORT';

export type GuestJourneys = {
  from: string;
  through: string;
  uniqueCdmx: number;
  reachedPuebla: number;
};

/** Only disclose the two cohort counts and their verified reporting window. */
export function readGuestJourneys(value: unknown, today: string): GuestJourneys | null {
  if (!value || typeof value !== 'object') return null;
  const { from, through, uniqueCdmx, reachedPuebla } = value as Partial<GuestJourneys>;
  if (typeof from !== 'string' || typeof through !== 'string' || through >= today) return null;
  const start = Date.parse(from + 'T00:00:00Z');
  const end = Date.parse(through + 'T00:00:00Z');
  if (end - start !== 29 * 86400000 || new Date(start).toISOString().slice(0, 10) !== from ||
      new Date(end).toISOString().slice(0, 10) !== through) return null;
  if (typeof uniqueCdmx !== 'number' || typeof reachedPuebla !== 'number' ||
      !Number.isSafeInteger(uniqueCdmx) || !Number.isSafeInteger(reachedPuebla) ||
      reachedPuebla < 0 || reachedPuebla > uniqueCdmx) return null;
  return { from, through, uniqueCdmx, reachedPuebla };
}
