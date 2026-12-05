import {cloudbedsWorkScope, normalizeCloudbedsWorkRecord, workTitle} from '@/domain/cloudbeds-work';
import {cleaningObstructionViews} from '@/domain/cleaning-obstruction';
import {currentInspectionQueue} from '@/domain/inspection-day-summary';
import {turnoverTrainingClock, TURNOVER_TRAINING_START_MINUTE, TURNOVER_TRAINING_INSPECTION_MINUTE, verificationBedList} from '@/domain/turnover-training';
import type {RuntimeState} from '@/domain/types';
import {getCloudbedsOperationsQueue} from './cloudbeds-operations';
import {currentPhysicalBlocks} from './current-physical-blocks';
import {getSharedDocumentRaw, readSharedDocumentFields, saveSharedDocument} from './house-store';

type TurnoverSheet = {date:string; capturedAt:string; beds:string[]};
const scope = (date:string) => 'front-desk-turnover-sheet-' + date;

export async function readTurnoverSheet(date:string):Promise<TurnoverSheet|null> {
    const doc = await getSharedDocumentRaw(scope(date));
    if (!doc) return null;
    const sheet = doc.state as Partial<TurnoverSheet> | null;
    if (sheet?.date !== date || !Number.isFinite(Date.parse(sheet.capturedAt || '')) ||
        !Array.isArray(sheet.beds) || !sheet.beds.every(bed => typeof bed === 'string' && bed.trim())) throw Error('Invalid turnover sheet.');
    return sheet as TurnoverSheet;
}

// The existing five-minute source refresh first runs this at 11:00 Mexico City time.
// Retry a missed capture during cleaning. Never reconstruct it from an afternoon inspection queue.
export async function captureTurnoverSheet() {
    const clock = turnoverTrainingClock(new Date());
    if (!clock || clock.minute < TURNOVER_TRAINING_START_MINUTE || clock.minute >= TURNOVER_TRAINING_INSPECTION_MINUTE) return 'NOT_DUE';
    const {date} = clock;
    if (await readTurnoverSheet(date)) return 'SAVED';
    const queue = await getCloudbedsOperationsQueue();
    const sources = {
        house:readSharedDocumentFields('house',['guestCases','operatingDate','rooms','roomControls']),
        work:getSharedDocumentRaw(cloudbedsWorkScope(date)),
    };
    const [houseDoc,workDoc,physicalBlocks] = await Promise.all([sources.house,sources.work,currentPhysicalBlocks(queue,sources)]);
    const house = houseDoc?.state as Partial<RuntimeState> | undefined;
    const at = new Date();
    if (turnoverTrainingClock(at)!.minute >= TURNOVER_TRAINING_INSPECTION_MINUTE || queue.date !== date || house?.operatingDate !== date || !Array.isArray(house.guestCases) ||
        physicalBlocks.status !== 'CURRENT' || !currentInspectionQueue({...queue,physicalBlocks},date,at.getTime())) throw Error('Current verification list unavailable.');
    const blocked = new Set(physicalBlocks.unitIds);
    for (const obstruction of cleaningObstructionViews(house.guestCases)) {
        if (obstruction.status === 'OPEN') blocked.add(obstruction.unitId);
    }
    const items = verificationBedList(queue,normalizeCloudbedsWorkRecord(workDoc?.state),blocked,at,true);
    const beds = items.map(item => workTitle(item));
    const sheet:TurnoverSheet = {date,capturedAt:at.toISOString(),beds};
    const saved = await saveSharedDocument(scope(date),sheet,0,'SYSTEM · Housekeeping turnover sheet');
    if (!saved.ok && !await readTurnoverSheet(date)) throw Error('Turnover sheet save unconfirmed.');
    return 'SAVED';
}
