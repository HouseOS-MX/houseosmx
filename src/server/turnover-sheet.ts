import {effectiveCloudbedsWorkState} from '@/domain/cloudbeds-readiness';
import {cloudbedsWorkScope, normalizeCloudbedsWorkRecord, workTitle} from '@/domain/cloudbeds-work';
import {cleaningObstructionViews} from '@/domain/cleaning-obstruction';
import {currentInspectionQueue} from '@/domain/inspection-day-summary';
import {turnoverTrainingClock, TURNOVER_TRAINING_INSPECTION_MINUTE, verificationBedList} from '@/domain/turnover-training';
import {TURNOVER_SHEET_MINUTE} from '@/domain/turnover-sheet-time';
import {operatingDateFor} from '@/domain/operating-day';
import {inspectedMoves} from '@/domain/inspected-moves';
import {bedReviewReason} from '@/domain/house-inventory-map-presentation';
import {readTurnoverRoomMap} from './turnover-room-map';
import {listRequirementsBySourceRefs} from './binding-store';
import {cloudbedsRequirementSourceRef} from '@/domain/cloudbeds-work';
import {bedEntryHold,confirmedUnitCheckIn,exactUnitCounts} from '@/domain/room-physical-state';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {apapacho} from '@/config/properties/apapacho';
import type {RuntimeState} from '@/domain/types';
import {getCloudbedsOperationsContext} from './cloudbeds-operations';
import {sameBedExtensions} from './cloudbeds-departures';
import {currentPhysicalBlocks} from './current-physical-blocks';
import {getSharedDocumentRaw, readSharedDocumentFields, saveSharedDocument} from './house-store';

type Note={unitId:string;label:string;reason:string};
type TurnoverSheet = {date:string; scheduledMinute?:number; capturedAt:string; beds:string[]; unitIds?:string[];condition?:Note[];review?:Note[];partial?:boolean};
const scope = (date:string) => 'front-desk-turnover-sheet-' + date;
const numeric=(a:Note,b:Note)=>a.label.localeCompare(b.label,'en',{numeric:true});

export async function readTurnoverSheet(date:string):Promise<TurnoverSheet|null> {
    const doc = await getSharedDocumentRaw(scope(date));
    if (!doc) return null;
    const sheet = doc.state as Partial<TurnoverSheet> | null;
    if (sheet?.date !== date || !Number.isFinite(Date.parse(sheet.capturedAt || '')) ||
        !Array.isArray(sheet.beds) || !sheet.beds.every(bed => typeof bed === 'string' && bed.trim()) ||
        (sheet.unitIds !== undefined && (!Array.isArray(sheet.unitIds) || sheet.unitIds.length !== sheet.beds.length ||
        !sheet.unitIds.every(id=>typeof id==='string' && id.trim())))) throw Error('Invalid turnover sheet.');
    for(const rows of [sheet.condition,sheet.review])if(rows!==undefined&&(!Array.isArray(rows)||
        !rows.every(row=>[row?.unitId,row?.label,row?.reason].every(v=>typeof v==='string'&&v.trim()))))throw Error('Invalid sheet detail.');
    return sheet as TurnoverSheet;
}

async function currentTurnoverList(date:string,original?:TurnoverSheet) {
    const context=await getCloudbedsOperationsContext();
    const {queue,today}=context;
    const snapshot=today.data;
    if(snapshot.date!==date||snapshot.property.id!==queue.property.id||snapshot.asOf!==queue.asOf)
        throw Error('Turnover source mismatch.');
    const inventory=snapshot.housekeeping.map(unit=>{
        const m=mapCloudbedsUnit(unit.roomID,unit.roomName);
        const room=apapacho.rooms.find(r=>r.id===m.houseRoomId);
        const label=String(m.houseRoomNumber).padStart(2,'0')+' · '+m.houseRoomName+(m.bedNumber?' · Bed '+m.bedNumber:'');
        return {unit,unitId:unit.roomID,houseRoomId:m.houseRoomId,workId:'turnover-'+date+'-'+unit.roomID,label,
            mapped:!!room&&(room.kind==='PRIVATE'?m.bedNumber===null:!!m.bedNumber)};
    });
    const sources = {
        house:readSharedDocumentFields('house',['guestCases','operatingDate','rooms','roomControls']),
        work:getSharedDocumentRaw(cloudbedsWorkScope(date)),
        tools:readSharedDocumentFields('tools',['maintenanceTickets']),
        requirements:listRequirementsBySourceRefs({propertyId:snapshot.property.id,source:'CLOUDBEDS',sourceRefs:queue.turnover.map(cloudbedsRequirementSourceRef),fresh:true}),
    };
    // Share the map's inspection proofs and restrictions, including passes from earlier days.
    const [houseDoc,workDoc,physicalBlocks,projection] = await Promise.all([
        sources.house,sources.work,currentPhysicalBlocks(queue,sources,inventory),readTurnoverRoomMap(context,sources)
    ]);
    const mappedUnits=new Map(projection.inventory?.rooms.flatMap(room=>room.units.map(unit=>[unit.unitId,unit] as const)));
    const house = houseDoc?.state as Partial<RuntimeState> | undefined;
    const at = new Date();
    if (queue.date !== date || house?.operatingDate !== date || !Array.isArray(house.guestCases) ||
        physicalBlocks.status !== 'CURRENT' || !currentInspectionQueue({...queue,physicalBlocks},date,at.getTime())) throw Error('Current verification list unavailable.');
    const passes=inspectedMoves(projection.inventory,queue.asOf,at.getTime());
    const blocked = new Set(physicalBlocks.unitIds.filter(id=>!passes.has(id)));
    for (const obstruction of cleaningObstructionViews(house.guestCases)) {
        if (obstruction.status === 'OPEN') blocked.add(obstruction.unitId);
    }
    const work=normalizeCloudbedsWorkRecord(workDoc?.state);
    const eligible=verificationBedList(queue,work,blocked,at,true);
    const occupied=exactUnitCounts(snapshot.activity?.inHouseUnitIds,snapshot.activity?.inHouseUnits);
    const extensions=sameBedExtensions(snapshot);
    const trace=snapshot.turnoverDay;
    const yesterday=new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
    const history=snapshot.mapUseHistory;
    const late=new Set([...(snapshot.activity?.lateArrivalUnitIds??[]),...(snapshot.activity?.unusedDepartureUnitIds??[])]);
    const due=new Set([...(trace?.due??[]),...(snapshot.activity?.checkoutUnitIds??[])]);
    for(const [id,use] of Object.entries(snapshot.completedMapUses??{}))if(use.date===date)due.add(id);
    // A printed row is history, never fresh evidence of bed use.
    const physicalDue=new Set(due);
    const originalLabels=new Map(original?.unitIds?.map((id,i)=>[id,original.beds[i]] as const));
    if(original&&!original.unitIds)for(const row of inventory)if(original.beds.includes(row.label))originalLabels.set(row.unitId,row.label);
    for(const id of originalLabels.keys())due.add(id);
    for(const row of [...original?.condition??[],...original?.review??[]]){
        due.add(row.unitId);
        originalLabels.set(row.unitId,row.label);
    }
    const excluded:Note[]=[];
    const condition:Note[]=[],review:Note[]=[];
    const clean=new Set<string>();
    let partial=!projection.current||snapshot.unfinishedReleases===null||!occupied||!Array.isArray(snapshot.activity?.lateArrivalUnitIds)||
        snapshot.activity?.diagnostics?.departures?.state==='INCOMPLETE'||queue.counts.unassignedDepartures>0;
    for(const {unit,unitId,workId,label,mapped,houseRoomId} of inventory){
        if(!mapped||inventory.filter(row=>row.unitId===unitId||row.label===label).length!==1){
            partial=true;
            if(!originalLabels.has(unitId)){
                const safeLabel=mapped?label:/^Vol\([1-8]\)$/.test(unit.roomName)?unit.roomName:'Unmapped unit';
                excluded.push({unitId,label:safeLabel,reason:mapped?'Duplicate mapping':'Confirm room and bed in Cloudbeds'});
            }
            continue;
        }
        const wasDue=due.delete(unitId);
        // Current occupancy supersedes all earlier checkout and original-sheet references.
        const exclude=(reason:string)=>excluded.push({unitId,label,reason});
        if(confirmedUnitCheckIn(unit,occupied?.get(unitId))||extensions.has(unitId)){
            exclude(extensions.has(unitId)?'Same-bed continuation':'Occupied');continue;
        }
        const item=queue.turnover.find(t=>t.roomID===unitId);
        const record=work[item?.id??workId];
        const saved=item?.conditionCheck&&record?effectiveCloudbedsWorkState(item,record):record;
        const stayPending=late.has(unitId)&&snapshot.completedMapUses?.[unitId]?.date!==date;
        const mappedUnit=mappedUnits.get(unitId);
        const restriction=bedEntryHold(unit,snapshot.property.id);
        const held=blocked.has(unitId)||unit.roomBlocked!==false||!!restriction||
            !!mappedUnit?.cloudbedsBlock||!!mappedUnit?.houseHold||mappedUnit?.state==='BLOCKED';
        const reasonForDesk=restriction||(mappedUnit&&bedReviewReason(mappedUnit));
        if(reasonForDesk&&!unit.roomBlocked){
            review.push({unitId,label,reason:reasonForDesk});continue;
        }
        if(mappedUnit?.state==='OCCUPIED'||mappedUnit?.occupancy==='OCCUPIED'){exclude('Occupied');continue;}
        const inUse=occupied?.has(unitId)||unit.roomOccupied||unit.sourceRoomOccupied===true;
        const clear=occupied&&!inUse&&unit.roomOccupied===false&&unit.occupancyState==='VACANT'&&!held&&
            item?.readinessReason!=='OCCUPANCY_CONFLICT'&&mappedUnit?.occupancy!=='INCOMPLETE'&&mappedUnit?.cloudbedsBlockKnown!==false;
        const unblocked=trace?.unblocked.includes(unitId);
        const ready=mappedUnit?.state==='INCOMING'||mappedUnit?.state==='VACANT';
        const move=passes.get(unitId);
        if(clear&&ready&&!unblocked&&(mappedUnit.inspectedToday||move&&operatingDateFor(new Date(move.at))===date)){
            exclude('Inspected today');continue;
        }
        // A daytime rollout or missed early refresh may have no overnight sample.
        // Only use covered history with a positive last-use record, never absence alone.
        const last=snapshot.lastOccupiedAt?.[unitId];
        const unused=history?.through===yesterday&&history.from<=yesterday&&
            history.units[unitId]?.date<=yesterday&&last&&Date.parse(last)<Date.parse(yesterday+'T11:00:00-06:00')&&
            snapshot.completedMapUses!==undefined&&snapshot.completedMapUses[unitId]?.date!==date;
        const reason=unblocked?'Block ended':stayPending?'Arrival still pending':
            trace?.overnight.includes(unitId)||unused?'Vacant overnight':'Daily vacancy check';
        const released=eligible.find(t=>t.roomID===unitId);
        if(clear&&released?.readinessReason==='PRIOR_RELEASE'&&released.houseRoomId===houseRoomId&&released.workReleased===true){
            condition.push({unitId,label,reason:released.conditionCheck==='DAILY_VACANCY'?reason:released.conditionCheck==='BLOCK_ENDED'?'Block ended · inspection required':released.conditionCheck?'Check condition after assignment change':'Previous release · inspection required'});continue;
        }
        if(clear&&released&&released.houseRoomId===houseRoomId&&(!stayPending||released.readinessReason==='ROOM_MOVE')&&!released.roomBlocked&&released.workReleased===true&&
            (released.mappingConfidence==='EXACT_ID'||released.mappingConfidence==='EXACT_LABEL')){
            // A reservation can end days after its last physical use. Never
            // downgrade an early checkout merely because the bed was empty at 07:00.
            const last=snapshot.lastOccupiedAt?.[unitId];
            if(released.readinessReason==='DEPARTURE'&&!physicalDue.has(unitId)&&trace?.overnight.includes(unitId)&&
                snapshot.completedMapUses&&Array.isArray(snapshot.activity?.checkoutUnitIds)&&
                last&&Date.parse(last)<Date.parse(date+'T00:00:00-06:00')){
                condition.push({unitId,label,reason:'Vacant overnight'});continue;
            }
            clean.add(unitId);continue;
        }
        if(saved?.status==='VERIFIED'&&saved.acceptance&&!unblocked){exclude('Inspected today');continue;}
        if(snapshot.unfinishedReleases?.[unitId]&&!item&&!inUse&&held){
            review.push({unitId,label,reason:'On hold · previous inspection outstanding'});continue;
        }
        const expected=physicalDue.has(unitId)||item?.kind==='TURNOVER'||item?.readinessReason==='DEPARTURE'||(wasDue&&!clear);
        if(expected&&(!stayPending||item?.readinessReason==='ROOM_MOVE')&&!(unblocked&&saved?.acceptance&&saved.status==='VERIFIED')){
            review.push({unitId,label,reason:held?'On hold':inUse?'Occupied · confirm with Front Desk':
                !clear?'Vacancy unconfirmed':'Confirm release and inspection'});
            continue;
        }
        if(!clear||!projection.current){
            exclude(unit.roomBlocked||mappedUnit?.cloudbedsBlock?'Cloudbeds block':held?'On hold':'Confirm vacancy with Front Desk');
            continue;
        }
        condition.push({unitId,label,reason});
    }
    // A unit lost from the current source can never be silently treated as inspected.
    for(const unitId of due){
        const label=originalLabels.get(unitId)??original?.review?.find(r=>r.unitId===unitId)?.label;
        if(label)review.push({unitId,label,reason:'Current assignment unconfirmed'});
        partial=true;
    }
    const items=eligible.filter(item=>item.roomID&&clean.delete(item.roomID));
    return {items,at,sourceAsOf:queue.asOf,condition:condition.sort(numeric),review:review.sort(numeric),excluded:excluded.sort(numeric),partial};
}

export async function readTurnoverReprint(original:TurnoverSheet) {
    const {items,sourceAsOf,condition,review,excluded,partial} = await currentTurnoverList(original.date,original);
    // Older 11 a.m. sheets saved the printed room and bed labels only.
    const originalUnits = new Set(original.unitIds ?? original.beds);
    const beds = items.map(item => {
        const label = workTitle(item);
        const key = original.unitIds ? (item.roomID || item.id) : label;
        return {label,added:!originalUnits.has(key)};
    });
    const checks=new Set(original.condition?.map(row=>row.unitId));
    return {sourceAsOf,beds,condition:condition.map(row=>({...row,added:!checks.has(row.unitId)})),review,excluded,partial};
}

// Keep the first successful morning capture immutable.
export async function captureTurnoverSheet() {
    const clock = turnoverTrainingClock(new Date());
    if (!clock || clock.minute < TURNOVER_SHEET_MINUTE || clock.minute >= TURNOVER_TRAINING_INSPECTION_MINUTE) return 'NOT_DUE';
    const {date} = clock;
    if (await readTurnoverSheet(date)) return 'SAVED';
    const {items,at,sourceAsOf,condition,review,partial} = await currentTurnoverList(date);
    // A refresh started before the cutoff can finish after it. Wait for the next sync.
    const source = turnoverTrainingClock(new Date(sourceAsOf));
    if (!source || source.date !== date || source.minute < TURNOVER_SHEET_MINUTE) return 'NOT_DUE';
    const completed = turnoverTrainingClock(at);
    if (!completed || completed.date !== date || completed.minute >= TURNOVER_TRAINING_INSPECTION_MINUTE) return 'NOT_DUE';
    const sheet:TurnoverSheet = {date,scheduledMinute:TURNOVER_SHEET_MINUTE,capturedAt:at.toISOString(),condition,review,partial,beds:items.map(workTitle),unitIds:items.map(item => item.roomID || item.id)};
    const saved = await saveSharedDocument(scope(date),sheet,0,'SYSTEM · Housekeeping turnover sheet');
    if (!saved.ok && !await readTurnoverSheet(date)) throw Error('Turnover sheet save unconfirmed.');
    return 'SAVED';
}
