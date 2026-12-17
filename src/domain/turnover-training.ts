import type { CloudbedsWorkItem, CloudbedsWorkState, CloudbedsWorkQueue } from './cloudbeds-work';
import {effectiveCloudbedsWorkState} from './cloudbeds-readiness';
import {overnightBedRead} from './housekeeping-day-view';
import { HOUSE_TIME_ZONE, operatingDateFor } from './operating-day';
export const TURNOVER_TRAINING_PROPERTY = '8335835769864192';
export const TURNOVER_TRAINING_START_DATE = '2026-12-01';
export const TURNOVER_TRAINING_START_MINUTE = 11 * 60;
export const TURNOVER_TRAINING_INSPECTION_MINUTE = 13 * 60 + 30;
export const TURNOVER_TRAINING_SOURCE_MAX_MS = 5 * 60000;
export type TurnoverTrainingPolicy = {
    propertyId: string;
    enabled: boolean;
    available: boolean;
    revision: number;
};
export type TurnoverTrainingContext = TurnoverTrainingPolicy & {
    date: string;
    asOf: string;
    sourceFreshness?: string;
    housekeepingAvailable?: boolean;
};
export function trainingContextForQueue(queue: CloudbedsWorkQueue | null | undefined): TurnoverTrainingContext | null {
    return queue?.turnoverTraining && queue.property?.id === queue.turnoverTraining.propertyId ? { ...queue.turnoverTraining, date: queue.date, asOf: queue.asOf,
        sourceFreshness: queue.sourceFreshness, housekeepingAvailable: queue.housekeepingAvailable } : null;
}
export function turnoverTrainingClock(at: Date) {
    if (!Number.isFinite(at.getTime()))
        return null;
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: HOUSE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at);
    const part = (key: string) => parts.find(value => value.type === key)?.value;
    return {
        date: `${part('year')}-${part('month')}-${part('day')}`,
        minute: Number(part('hour')) * 60 + Number(part('minute')),
    };
}
export function currentTurnoverTraining(context: TurnoverTrainingContext | null | undefined, at = new Date()) {
    return currentTrainingSource(context,at,false);
}
function currentTrainingSource(context:TurnoverTrainingContext|null|undefined,at:Date,listingOnly:boolean){
    const clock = turnoverTrainingClock(at);
    const age = at.getTime() - Date.parse(context?.asOf || '');
    if (!context?.available || !context.enabled || context.propertyId !== TURNOVER_TRAINING_PROPERTY ||
        !clock || context.date < TURNOVER_TRAINING_START_DATE || context.date !== clock.date ||
        (context.date !== operatingDateFor(at) && !(listingOnly&&overnightBedRead(operatingDateFor(at),context.date,context.asOf,at))) || context.sourceFreshness !== 'LIVE' ||
        context.housekeepingAvailable !== true || !Number.isFinite(age) || age < 0 ||
        age > TURNOVER_TRAINING_SOURCE_MAX_MS)
        return false;
    return true;
}
export function turnoverTrainingPhase(context: TurnoverTrainingContext | null | undefined, at = new Date()) {
    const clock = turnoverTrainingClock(at);
    if (!clock || !currentTurnoverTraining(context, at) || clock.minute < TURNOVER_TRAINING_START_MINUTE)
        return null;
    return clock.minute < TURNOVER_TRAINING_INSPECTION_MINUTE ? 'TURNOVER' as const : 'INSPECTION' as const;
}
/** A training handoff never supplies physical release, mapping or source authority. */
export function trainingCheckoutBed(item: CloudbedsWorkItem, context: TurnoverTrainingContext | null | undefined, at = new Date(), blocked = false) {
    return releasedTrainingBed(item,context,at,blocked,false);
}
function releasedTrainingBed(item:CloudbedsWorkItem,context:TurnoverTrainingContext|null|undefined,at:Date,blocked:boolean,listingOnly:boolean){
    const releasedByMove=item.readinessReason==='ROOM_MOVE'&&item.roomMoveVacancyConfirmed===true&&
        Boolean(item.roomMoveId&&item.roomID&&item.previousRoomIDs?.includes(item.roomID))&&
        item.requirementSourceRef===`${item.id}:move:${item.roomMoveId}`;
    return Boolean(currentTrainingSource(context, at, listingOnly) && !blocked && !item.entryHold && !item.confirmedCheckIn && item.kind === 'TURNOVER' &&
        item.ownerFunction === 'Cleaning' && (item.readinessReason === 'DEPARTURE'||item.readinessReason==='PRIOR_RELEASE'||releasedByMove) &&
        item.roomID && item.houseRoomId && ['EXACT_ID', 'EXACT_LABEL'].includes(item.mappingConfidence || '') &&
        item.workReleased === true && item.releaseState === 'RELEASED' &&
        item.roomOccupied === false && item.roomBlocked === false);
}
export function trainingInspectionAllowed(item: CloudbedsWorkItem, state: CloudbedsWorkState, context: TurnoverTrainingContext | null | undefined, at = new Date(), blocked = false) {
    return turnoverTrainingPhase(context, at) === 'INSPECTION' && trainingCheckoutBed(item, context, at, blocked) &&
        ['OPEN', 'IN_PROGRESS', 'REJECTED'].includes(state.status);
}
/** Display only: no submitted state, actor or acceptance record is manufactured. */
export function trainingTurnoverLabel(item: CloudbedsWorkItem, state: CloudbedsWorkState, context: TurnoverTrainingContext | null | undefined, at = new Date(), blocked = false) {
    if (!trainingCheckoutBed(item, context, at, blocked) || !['OPEN', 'IN_PROGRESS', 'SUBMITTED'].includes(state.status))
        return null;
    const phase = turnoverTrainingPhase(context, at);
    return phase === 'INSPECTION' ? 'AWAITING_INSPECTION' as const : phase === 'TURNOVER' ? 'TURNOVER' as const : null;
}
/** The same public schedule is used by clients; server authorization uses its own clock. */
export function nextTurnoverTrainingBoundary(at = new Date()) {
    const clock = turnoverTrainingClock(at);
    if (!clock)
        return null;
    const minute = clock.minute < TURNOVER_TRAINING_START_MINUTE ? TURNOVER_TRAINING_START_MINUTE :
        clock.minute < TURNOVER_TRAINING_INSPECTION_MINUTE ? TURNOVER_TRAINING_INSPECTION_MINUTE : 24 * 60;
    return Date.parse(`${clock.date}T00:00:00-06:00`) + minute * 60000;
}

/** Reception and the inventory map describe the same physical inspection queue. */
export function bedAwaitsInspection(item: CloudbedsWorkItem, state: CloudbedsWorkState, context: TurnoverTrainingContext | null | undefined, at: Date, blocked: boolean, includeMorningHandoff = false) {
    if (item.entryHold || item.confirmedCheckIn || item.kind !== 'TURNOVER' || item.workReleased === false || item.roomOccupied === true) return false;
    if (item.conditionCheck) state = effectiveCloudbedsWorkState(item, state, blocked);
    // Both lists include released beds immediately. Sign-off and the map's
    // inspection state still follow the authorized handoff time.
    // Keep an already submitted checklist in place if a hold arrives mid-edit.
    // Front Desk disables its controls. New releases still require a clear bed.
    if (state.status === 'SUBMITTED') return includeMorningHandoff || trainingTurnoverLabel(item, state, context, at, blocked) !== 'TURNOVER';
    if (includeMorningHandoff && turnoverTrainingPhase(context, at) !== 'INSPECTION')
        return ['OPEN', 'IN_PROGRESS', 'REJECTED'].includes(state.status) && releasedTrainingBed(item, context, at, blocked, true);
    return trainingInspectionAllowed(item, state, context, at, blocked);
}

export function verificationBedList(queue: CloudbedsWorkQueue | null | undefined, work: Record<string, CloudbedsWorkState>, blocked: ReadonlySet<string>, at: Date, includeMorningHandoff = false) {
    const context = trainingContextForQueue(queue);
    return (queue?.turnover ?? []).filter(item => bedAwaitsInspection(item, work[item.id] ?? {status:'OPEN',evidence:[]}, context, at,
        Boolean(item.roomID && blocked.has(item.roomID)), includeMorningHandoff)).sort((a,b) =>
            (a.houseRoomNumber ?? Infinity) - (b.houseRoomNumber ?? Infinity) ||
            (a.bedNumber ?? 0) - (b.bedNumber ?? 0) || a.id.localeCompare(b.id));
}
