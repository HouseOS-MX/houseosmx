import {inspectedMoves} from '@/domain/inspected-moves';
import {overnightBedRead} from '@/domain/housekeeping-day-view';
import {carryPriorMapInspections} from './map-prior-inspections';
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import { getCloudbedsOperationsContext } from './cloudbeds-operations';
import { getSharedDocument, readSharedDocumentFields } from './house-store';
import { listRequirementsBySourceRefs } from './binding-store';
import { governedRequirement, incompleteTurnoverGovernance } from './turnover-three-s';
import { cloudbedsRequirementSourceRef, cloudbedsWorkScope, normalizeCloudbedsWorkRecord } from '@/domain/cloudbeds-work';
import { effectiveCloudbedsWorkState } from '@/domain/cloudbeds-readiness';
import { openBedBlockUnitIds } from '@/domain/front-desk-controls';
import { cleaningObstructionViews, workAfterCleaningClearance } from '@/domain/cleaning-obstruction';
import { commissioningRoomMoveHistory, commissioningUnconfirmedUnitIds } from '@/domain/commissioning-room-move';
import { activeBlockingTurnoverDefects } from '@/domain/housekeeping-defects';
import { overviewRoomMap } from '@/domain/overview-room-map';
import { trainingCheckoutBed, trainingContextForQueue, TURNOVER_TRAINING_PROPERTY } from '@/domain/turnover-training';
import { turnoverUnitReadiness, type TurnoverRoomMapSnapshot } from '@/domain/turnover-unit-map';
import { mapCloudbedsUnit } from '@/config/integrations/cloudbeds-apapacho';
import type { RuntimeState } from '@/domain/types';
import type { ToolsState } from '@/domain/tools';
import {projectHouseInventoryMap,type MapSavedSources} from './house-inventory-map';
/** Map-only projection: no guest names, reservation IDs, People or full House/Tools response. */
export async function readTurnoverRoomMap(sourceContext?:Awaited<ReturnType<typeof getCloudbedsOperationsContext>>,sources?:MapSavedSources): Promise<TurnoverRoomMapSnapshot> {
    const { queue, today } = sourceContext||await getCloudbedsOperationsContext();
    if (queue.property.id !== TURNOVER_TRAINING_PROPERTY || today.data.property.id !== TURNOVER_TRAINING_PROPERTY)
        throw Error('Map source property mismatch.');
    const [houseRead, toolsRead, workRead, requirementsRead] = await Promise.allSettled([
        sources?.house??readSharedDocumentFields('house', ['operatingDate', 'guestCases', 'roomControls', 'rooms']),
        sources?.tools??readSharedDocumentFields('tools', ['maintenanceTickets']),
        sources?.work??getSharedDocument(cloudbedsWorkScope(queue.date)),
        sources?.requirements??listRequirementsBySourceRefs({ propertyId: TURNOVER_TRAINING_PROPERTY, source: 'CLOUDBEDS', sourceRefs: queue.turnover.map(cloudbedsRequirementSourceRef), fresh: true }),
    ]);
    const houseDoc = houseRead.status==='fulfilled'?houseRead.value:null;
    const toolsDoc = toolsRead.status==='fulfilled'?toolsRead.value:null;
    const workDoc = workRead.status==='fulfilled'?workRead.value:null;
    const requirements = requirementsRead.status==='fulfilled'?requirementsRead.value:[];
    const house = houseDoc?.state as Partial<RuntimeState> | undefined, tools = toolsDoc?.state as Partial<ToolsState> | undefined;
    const age = Date.now() - Date.parse(queue.asOf);
    const current = Boolean(workRead.status==='fulfilled' && requirementsRead.status==='fulfilled' && house && tools && Array.isArray(house.guestCases) && Array.isArray(tools.maintenanceTickets) && (house.operatingDate === queue.date ||
        (today.data.date === queue.date && today.data.asOf === queue.asOf && overnightBedRead(house.operatingDate,queue.date,queue.asOf))) && queue.sourceFreshness === 'LIVE' && queue.housekeepingAvailable === true && Number.isFinite(age) && age >= 0 && age <= 300000);
    const governance = incompleteTurnoverGovernance(queue, requirements), unavailable = new Set(governance.issues.map(issue => issue.workId));
    const states = workAfterCleaningClearance(queue.turnover, normalizeCloudbedsWorkRecord(workDoc?.state), cleaningObstructionViews(house?.guestCases || []));
    const blocked = openBedBlockUnitIds(house?.guestCases || [], current?roomMoveBlockContext(queue,states):undefined);
    const controls = { ...(house?.roomControls || {}) };
    for (const [id, status] of Object.entries(house?.rooms || {}))
        if (['BLOCKED', 'BED_BUG_CONTAINMENT', 'SPECIAL_HOLD', 'AT_RISK'].includes(status))
            controls[id] = { ...controls[id], status };
    let verificationPending = false;
    for (const item of queue.turnover) {
        if (item.roomID && (activeBlockingTurnoverDefects(tools?.maintenanceTickets || [], item.id).length || ['BLOCKED', 'BED_BUG_CONTAINMENT', 'SPECIAL_HOLD', 'AT_RISK'].includes(controls[item.houseRoomId || '']?.status || '')))
            blocked.add(item.roomID);
        const state = effectiveCloudbedsWorkState(item, states[item.id] || { status: 'OPEN', evidence: [] }, Boolean(item.roomID && blocked.has(item.roomID)));
        const requirement = governedRequirement(item, requirements);
        const verifiedAge = Date.now() - Date.parse(state.acceptance?.verifiedAt || '');
        // The work CAS notifies before the selected Requirement finishes. Only
        // a recent genuine saved inspection can need this short read-only gap
        // recovery; history, missing linkage, holds and failed source cannot.
        if (current && !unavailable.has(item.id) && state.status === 'VERIFIED' &&
            state.acceptance && requirement && requirement.status !== 'VERIFIED' &&
            !['CANCELLED', 'SUPERSEDED'].includes(requirement.status) &&
            Number.isFinite(verifiedAge) && verifiedAge >= 0 && verifiedAge <= 30_000 &&
            item.roomOccupied !== true && item.roomBlocked !== true && item.workReleased !== false &&
            !Boolean(item.roomID && blocked.has(item.roomID))) verificationPending = true;
        // Missing/stale proof qualifies saved work; it never creates new work.
        if (state.status === 'VERIFIED' && (!current || requirement?.status !== 'VERIFIED')) unavailable.add(item.id);
        states[item.id] = state;
    }
    const unconfirmed = commissioningUnconfirmedUnitIds(house?.guestCases || [], queue.turnover, states, queue.date);
    for (const item of queue.turnover) if (item.roomID && unavailable.has(item.id)) unconfirmed.add(item.roomID);
    const source = current ? queue : null, context = trainingContextForQueue(source);
    let inventory=await projectHouseInventoryMap({today:today.data,confirmedAt:today.sync?.syncedAt??null,current:today.sync?.freshness==='LIVE',governanceIssues:unavailable,training:context,workCurrent:current,holds:blocked,holdsKnown:current,roomHolds:new Set(Object.entries(controls).filter(([,v])=>['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(v.status||'')).map(([id])=>id)),turnover:queue.turnover,work:states,requirementIds:new Map(queue.turnover.flatMap(item=>{const r=governedRequirement(item,requirements);return r?[[item.id,r.id] as [string,string]]:[]})),unconfirmed,now:Date.now()});
    if(current&&Array.isArray(tools?.maintenanceTickets)){
        // A historic move is not a permanent hold. Only a later, independently
        // verified pass can resolve it on a day without any current work for that unit.
        const moveDates=new Map<string,string>();
        for(const row of house?.guestCases??[]){
            const history=commissioningRoomMoveHistory(row);
            if(history&&history.sourceDate>(moveDates.get(history.unitId)??''))moveDates.set(history.unitId,history.sourceDate);
        }
        try{inventory=await carryPriorMapInspections(inventory,today.data,queue.turnover,unconfirmed,tools.maintenanceTickets,moveDates,house?.guestCases);}
        catch{/* Preserve current occupancy and leave historical readiness unconfirmed. */}
    }
    const passes=inspectedMoves(inventory,queue.asOf,Date.now());
    for(const id of passes.keys()){
        blocked.delete(id);
        unconfirmed.delete(id);
    }
    const rooms = overviewRoomMap(today.data, queue.turnover, states, controls, blocked, { verifiedOnly: true, readinessAvailable: current, unconfirmedUnitIds: unconfirmed, training: context, trainingUnavailableWorkIds: unavailable });
    const units = today.data.housekeeping.map(unit => {
        const mapping = mapCloudbedsUnit(unit.roomID, unit.roomName), item = queue.turnover.find(row => row.roomID === unit.roomID && row.kind === 'TURNOVER'), state = item ? states[item.id] : undefined;
        const isBlocked = blocked.has(unit.roomID), unknown = unconfirmed.has(unit.roomID) || Boolean(item && unavailable.has(item.id));
        const display = passes.has(unit.roomID)?{status:"READY" as const,label:"Verified ready"}:turnoverUnitReadiness(unit, item, state, source, isBlocked, unknown);
        const training = context && item && state && ['OPEN', 'IN_PROGRESS', 'SUBMITTED'].includes(state.status) && !unknown && trainingCheckoutBed(item, context, new Date(), isBlocked) ? { context, state: state.status as 'OPEN' | 'IN_PROGRESS' | 'SUBMITTED' } : undefined;
        return { unitId: unit.roomID, roomId: mapping.houseRoomId, bedNumber: mapping.bedNumber, ...display, ...(training ? { training } : {}) };
    });
    return { ok: true, propertyId: TURNOVER_TRAINING_PROPERTY, date: queue.date, asOf: queue.asOf, current, rooms, units, inventory:{...inventory,workRevision:workDoc?.revision??0},workRevision: workDoc?.revision ?? 0, ...(verificationPending ? { verificationPending: true as const } : {}) };
}
