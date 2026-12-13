import {cloudbedsWorkScope, normalizeCloudbedsWorkRecord, workTitle} from '@/domain/cloudbeds-work';
import {cleaningObstructionViews} from '@/domain/cleaning-obstruction';
import {currentInspectionQueue} from '@/domain/inspection-day-summary';
import {turnoverTrainingClock, TURNOVER_TRAINING_START_MINUTE, TURNOVER_TRAINING_INSPECTION_MINUTE, verificationBedList} from '@/domain/turnover-training';
import type {RuntimeState} from '@/domain/types';
import {getCloudbedsOperationsQueue} from './cloudbeds-operations';
import {currentPhysicalBlocks} from './current-physical-blocks';
import {getSharedDocumentRaw, readSharedDocumentFields, saveSharedDocument} from './house-store';

type TurnoverSheet = {date:string; capturedAt:string; beds:string[]; unitIds?:string[]};
const scope = (date:string) => 'front-desk-turnover-sheet-' + date;

export async function readTurnoverSheet(date:string):Promise<TurnoverSheet|null> {
    const doc = await getSharedDocumentRaw(scope(date));
    if (!doc) return null;
    const sheet = doc.state as Partial<TurnoverSheet> | null;
    if (sheet?.date !== date || !Number.isFinite(Date.parse(sheet.capturedAt || '')) ||
        !Array.isArray(sheet.beds) || !sheet.beds.every(bed => typeof bed === 'string' && bed.trim()) ||
        (sheet.unitIds !== undefined && (!Array.isArray(sheet.unitIds) || sheet.unitIds.length !== sheet.beds.length ||
        !sheet.unitIds.every(id=>typeof id==='string' && id.trim())))) throw Error('Invalid turnover sheet.');
    return sheet as TurnoverSheet;
}

async function currentTurnoverList(date:string) {
    const queue = await getCloudbedsOperationsQueue();
    const sources = {
        house:readSharedDocumentFields('house',['guestCases','operatingDate','rooms','roomControls']),
        work:getSharedDocumentRaw(cloudbedsWorkScope(date)),
    };
    const [houseDoc,workDoc,physicalBlocks] = await Promise.all([sources.house,sources.work,currentPhysicalBlocks(queue,sources)]);
    const house = houseDoc?.state as Partial<RuntimeState> | undefined;
    const at = new Date();
    if (queue.date !== date || house?.operatingDate !== date || !Array.isArray(house.guestCases) ||
        physicalBlocks.status !== 'CURRENT' || !currentInspectionQueue({...queue,physicalBlocks},date,at.getTime())) throw Error('Current verification list unavailable.');
    const blocked = new Set(physicalBlocks.unitIds);
    for (const obstruction of cleaningObstructionViews(house.guestCases)) {
        if (obstruction.status === 'OPEN') blocked.add(obstruction.unitId);
    }
    const items = verificationBedList(queue,normalizeCloudbedsWorkRecord(workDoc?.state),blocked,at,true);
    return {items,at,sourceAsOf:queue.asOf};
}

export async function readTurnoverReprint(original:TurnoverSheet) {
    const {items,sourceAsOf} = await currentTurnoverList(original.date);
    // Older 11 a.m. sheets saved the printed room and bed labels only.
    const originalUnits = new Set(original.unitIds ?? original.beds);
    const beds = items.map(item => {
        const label = workTitle(item);
        const key = original.unitIds ? (item.roomID || item.id) : label;
        return {label,added:!originalUnits.has(key)};
    });
    return {sourceAsOf,beds};
}

// Keep the first successful morning capture immutable.
export async function captureTurnoverSheet() {
    const clock = turnoverTrainingClock(new Date());
    if (!clock || clock.minute < TURNOVER_TRAINING_START_MINUTE || clock.minute >= TURNOVER_TRAINING_INSPECTION_MINUTE) return 'NOT_DUE';
    const {date} = clock;
    if (await readTurnoverSheet(date)) return 'SAVED';
    const {items,at} = await currentTurnoverList(date);
    const completed = turnoverTrainingClock(at);
    if (!completed || completed.date !== date || completed.minute >= TURNOVER_TRAINING_INSPECTION_MINUTE) return 'NOT_DUE';
    const sheet:TurnoverSheet = {date,capturedAt:at.toISOString(),beds:items.map(workTitle),unitIds:items.map(item => item.roomID || item.id)};
    const saved = await saveSharedDocument(scope(date),sheet,0,'SYSTEM · Housekeeping turnover sheet');
    if (!saved.ok && !await readTurnoverSheet(date)) throw Error('Turnover sheet save unconfirmed.');
    return 'SAVED';
}
