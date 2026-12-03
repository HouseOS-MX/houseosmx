/** Presentation policy. Canonical work, saved signals and their audits have their own lifecycle. */
export const HOUSEKEEPING_ALERTS_PAUSED = true;

export type HousekeepingAlertSource = {
  domain?: string;
  polarity?: string;
  source?: string;
  requirementSource?: string;
  sourceRef?: string;
  standardId?: string;
  policy?: { standardId?: string };
  ownerFunction?: string;
  owner?: string;
};

/** Control queues label every Cloudbeds requirement HOUSEKEEPING, including Reception work. */
export function isHousekeepingAlertPaused(row: HousekeepingAlertSource): boolean {
  if (!HOUSEKEEPING_ALERTS_PAUSED) return false;
  if (row.domain === 'HOUSEKEEPING') return row.polarity !== 'STRENGTH';
  if (row.requirementSource === 'HOUSEKEEPING' || (row.source === 'HOUSEKEEPING' && row.policy)) return true;
  const standard = row.standardId ?? row.policy?.standardId;
  if (row.source === 'GUEST') return standard === 'std-frontdesk-room-move-turnover';
  if (row.source === 'STANDARD') {
    return standard === 'std-bathroom' && row.sourceRef?.startsWith('bathroom-condition:') === true;
  }
  const ownerFunction = row.ownerFunction ?? row.owner;
  const cleaningOwnsWork = ownerFunction === 'Cleaning' || ownerFunction === 'Housekeeping'
    || ownerFunction === 'CLEANING' || ownerFunction === 'CLEANING_MANAGER' || ownerFunction === 'Cleaning Lead';
  if (row.source === 'TASK') return cleaningOwnsWork;
  if (row.source !== 'CLOUDBEDS' && row.source !== 'HOUSEKEEPING') return false;
  return standard === 'std-cloudbeds-turnover' || standard === 'std-stayover-clean'
    || cleaningOwnsWork;
}
