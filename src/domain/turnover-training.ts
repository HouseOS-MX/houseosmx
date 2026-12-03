import type { CloudbedsWorkItem, CloudbedsWorkState, CloudbedsWorkQueue } from './cloudbeds-work';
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
    const clock = turnoverTrainingClock(at);
    const age = at.getTime() - Date.parse(context?.asOf || '');
    if (!context?.available || !context.enabled || context.propertyId !== TURNOVER_TRAINING_PROPERTY ||
        !clock || context.date < TURNOVER_TRAINING_START_DATE || context.date !== clock.date ||
        context.date !== operatingDateFor(at) || context.sourceFreshness !== 'LIVE' ||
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
    return Boolean(currentTurnoverTraining(context, at) && !blocked && item.kind === 'TURNOVER' &&
        item.ownerFunction === 'Cleaning' && item.readinessReason === 'DEPARTURE' &&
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
export function bedAwaitsInspection(item: CloudbedsWorkItem, state: CloudbedsWorkState, context: TurnoverTrainingContext | null | undefined, at: Date, blocked: boolean) {
    if (item.kind !== 'TURNOVER' || item.workReleased === false || item.roomOccupied === true) return false;
    if (state.status === 'SUBMITTED') return trainingTurnoverLabel(item, state, context, at, blocked) !== 'TURNOVER';
    return trainingInspectionAllowed(item, state, context, at, blocked);
}
