import type { CloudbedsWorkQueue, CloudbedsWorkState, CloudbedsWorkItem } from './cloudbeds-work';
import { effectiveCloudbedsWorkState } from './cloudbeds-readiness';
import { physicalOccupancyState } from './room-physical-state';
import { trainingContextForQueue, trainingTurnoverLabel, turnoverTrainingPhase, type TurnoverTrainingContext } from './turnover-training';
import type { RoomMapRow, RoomMapStatus } from './overview-room-map';
export type MapPhysicalUnit = {
    roomID: string;
    roomName: string;
    roomOccupied: boolean;
    roomCondition: string;
    roomBlocked: boolean;
    occupancyState?: 'OCCUPIED' | 'VACANT' | 'INCOMPLETE';
};
export type CanonicalMapUnit = {
    unitId: string;
    roomId: string | null;
    bedNumber: number | null;
    status: RoomMapStatus;
    label: string;
    training?: {
        context: TurnoverTrainingContext;
        state: 'OPEN' | 'IN_PROGRESS' | 'SUBMITTED';
    };
};
export type TurnoverRoomMapSnapshot = {
    inventory?: import('./house-inventory-map').InventoryMap;
    verificationPending?: true;
    workRevision?: number;
    ok: true;
    propertyId: string;
    date: string;
    asOf: string;
    current: boolean;
    rooms: RoomMapRow[];
    units: CanonicalMapUnit[];
};
/** Physical occupancy and holds always win; clean PMS condition never supplies verification. */
export function turnoverUnitReadiness(unit: MapPhysicalUnit, item: CloudbedsWorkItem | undefined, work: CloudbedsWorkState | undefined, queue: CloudbedsWorkQueue | null, blocked = false, unconfirmed = false, now = Date.now()): {
    status: RoomMapStatus;
    label: string;
} {
    if (blocked || unit.roomBlocked)
        return { status: 'BLOCKED', label: 'Blocked · release prohibited' };
    const occupancy = physicalOccupancyState(unit);
    if (occupancy === 'OCCUPIED')
        return { status: 'OCCUPIED', label: 'Occupied' };
    if (occupancy === 'INCOMPLETE')
        return { status: 'UNKNOWN', label: 'Occupancy needs reconciliation' };
    const age = now - Date.parse(queue?.asOf || '');
    if (!queue || queue.sourceFreshness !== 'LIVE' || queue.housekeepingAvailable !== true || !Number.isFinite(age) || age < 0 || age > 300000)
        return { status: 'UNKNOWN', label: 'Current readiness unavailable' };
    if (unconfirmed)
        return { status: 'UNKNOWN', label: 'Readiness unconfirmed' };
    if (!item)
        return { status: 'VACANT', label: 'Vacant · no current verified turnover' };
    if (item.workReleased === false)
        return { status: 'AT_RISK', label: 'Departure/late-checkout hold · release prohibited' };
    const state = effectiveCloudbedsWorkState(item, work || { status: 'OPEN', evidence: [] }, blocked);
    if (state.status === 'VERIFIED')
        return state.acceptance ? { status: 'READY', label: 'Verified ready' } : { status: 'UNKNOWN', label: 'Physical acceptance unavailable' };
    if (state.status === 'REJECTED')
        return { status: 'AT_RISK', label: 'Needs rework · failed inspection' };
    const training = trainingTurnoverLabel(item, state, trainingContextForQueue(queue), new Date(now), blocked);
    if (training === 'AWAITING_INSPECTION')
        return { status: 'INSPECTION_DUE', label: 'Awaiting inspection' };
    if (training === 'TURNOVER')
        return { status: 'TURNOVER_DUE', label: 'Turnover · inspection opens 13:30' };
    if (state.status === 'SUBMITTED')
        return { status: 'INSPECTION_DUE', label: 'Awaiting inspection' };
    if (state.status === 'IN_PROGRESS')
        return { status: 'CLEANING', label: 'Cleaning' };
    return { status: 'TURNOVER_DUE', label: 'Turnover' };
}
export function displayCanonicalMapUnit(unit: CanonicalMapUnit, now: number, asOf: string): CanonicalMapUnit {
    const age = now - Date.parse(asOf);
    if (!Number.isFinite(age) || age < 0 || age > 300000)
        return unit.status === 'BLOCKED' ? unit : { ...unit, status: 'UNKNOWN', label: 'Current readiness unavailable' };
    if (!unit.training)
        return unit;
    const phase = turnoverTrainingPhase(unit.training.context, new Date(now));
    if (phase === 'INSPECTION') return { ...unit, status: 'INSPECTION_DUE', label: 'Awaiting inspection' };
    if (phase === 'TURNOVER') return { ...unit, status: 'TURNOVER_DUE', label: 'Turnover · inspection opens 13:30' };
    // The scheduled overlay ends with its dated cohort; retain genuine normal work.
    return unit.training.state === 'SUBMITTED' ? { ...unit, status: 'INSPECTION_DUE', label: 'Awaiting inspection' } :
        unit.training.state === 'IN_PROGRESS' ? { ...unit, status: 'CLEANING', label: 'Cleaning' } : { ...unit, status: 'TURNOVER_DUE', label: 'Turnover' };
}
