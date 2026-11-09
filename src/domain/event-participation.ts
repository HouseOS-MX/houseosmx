import type {CalendarEvent,EventActualFact,EventPlan,EventSuccessMeasure} from './tools';

type EventDate=Pick<CalendarEvent,'id'|'date'>;
export type EventParticipation={
 date:string|null;participants:number|null;participantLabel:string;participantVerification:string;
 outsideParticipants:number|null;guestsInHouse:number|null;occupancyVerification:string;
 averageAttendance:number|null;peakAttendance:number|null;ratePct:number|null;reason:string;
 participantSource:string|null;occupancySource:string|null;recorded:boolean;
};
const count=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const attendance=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
const verified=(fact:EventActualFact|undefined)=>Boolean(fact&&count(fact.value)&&['VERIFIED_SOURCE','VERIFIED_MANUAL'].includes(fact.verification)&&typeof fact.source==='string'&&fact.source.trim()&&typeof fact.recordedAt==='string'&&Number.isFinite(Date.parse(fact.recordedAt))&&(fact.verification!=='VERIFIED_MANUAL'||typeof fact.actor==='string'&&fact.actor.trim()));
const calendarDate=(date:string|undefined)=>Boolean(date&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date);
const wrongDate=(fact:EventActualFact|undefined,date:string)=>[...(typeof fact?.source==='string'?fact.source:'').matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].some(match=>match[0]!==date);
const verification=(fact:EventActualFact|undefined)=>fact&&['VERIFIED_SOURCE','VERIFIED_MANUAL','UNKNOWN'].includes(fact.verification)?fact.verification:'UNKNOWN';
export const participationPercentUnit=(unit:string)=>/^(?:%|percent(?:age)?)(?: of (?:occupancy|in[- ]house guests))?$/i.test(unit.trim());
export function participationTargetActual(measure:EventSuccessMeasure,value:EventParticipation){
 if((measure.denominator??'GUESTS_IN_HOUSE')!=='GUESTS_IN_HOUSE'||(measure.measurementScope??'OCCURRENCE')!=='OCCURRENCE'||!participationPercentUnit(measure.unit))return undefined;
 return value.ratePct??undefined;
}

/** Read-only interpretation of saved occurrence facts. A verified count is not
 * automatically an in-house count. Only an explicit source declaration qualifies
 * it; names, planning targets, averages, peak attendance and today's occupancy do
 * not. No narrative number extraction, new stored fields or source reads. */
export function eventParticipation(event:EventDate|undefined,plan:EventPlan|undefined):EventParticipation{
 const p=plan?.performance,unique=p?.facts?.UNIQUE_EVENT_PARTICIPANTS,occupancy=p?.facts?.GUESTS_IN_HOUSE;
 const hasUnique=Boolean(unique),raw=count(unique?.value)?unique!.value!:null;
 const source=typeof unique?.source==='string'?unique.source.trim():'';
 // These are literal population declarations in the existing Source field, not
 // inferred membership. Ambiguous or mixed descriptions remain unqualified.
 const inHouse=/^(?:unique )?in[- ]house (?:participants|guests)(?: only)?(?:\s*[·:;]\s*.*)?$/i.test(source)&&!/\b(?:outside|external|average|peak|not)\b/i.test(source);
 const outside=/^(?:(?:unique )?(?:outside|external) (?:participants|attendees|guests)(?: only)?(?:\s*[·:;]\s*.*)?|no outside guests?\.?)$/i.test(source)&&!(/\bin[- ]house\b/i.test(source));
 const outsideConfirmed=verified(unique)&&outside&&(!/^no outside/i.test(source)||raw===0);
 const participants=hasUnique?(outsideConfirmed?null:raw):count(p?.participants)?p!.participants!:null;
 const guestsInHouse=occupancy?(count(occupancy.value)?occupancy.value!:null):count(p?.guestsInHouse)?p!.guestsInHouse!:null;
 const result:EventParticipation={date:calendarDate(event?.date)?event!.date:null,participants,participantLabel:hasUnique?'Recorded as unique event participants':'Legacy participant count',participantVerification:hasUnique?verification(unique):'UNVERIFIED LEGACY',outsideParticipants:outsideConfirmed?raw:null,guestsInHouse,occupancyVerification:occupancy?verification(occupancy):'UNVERIFIED LEGACY',averageAttendance:attendance(p?.facts?.AVERAGE_ATTENDANCE?.value),peakAttendance:attendance(p?.facts?.PEAK_ATTENDANCE?.value),ratePct:null,reason:'Unique in-house participation is not established by the saved count source. The in-house/outside split is unknown.',participantSource:typeof unique?.source==='string'?unique.source:null,occupancySource:typeof occupancy?.source==='string'?occupancy.source:null,recorded:participants!==null||outsideConfirmed||guestsInHouse!==null||Boolean(unique||occupancy)};
 result.recorded=participants!==null||outsideConfirmed||guestsInHouse!==null||result.averageAttendance!==null||result.peakAttendance!==null;
 if(event&&plan&&plan.eventId!==event.id)return {...result,participants:null,outsideParticipants:null,guestsInHouse:null,averageAttendance:null,peakAttendance:null,participantSource:null,occupancySource:null,recorded:false,reason:'The selected occurrence does not match these saved results.'};
 if(!event||!result.date){result.reason='The selected occurrence and date could not be matched to these saved results.';return result;}
 if(outsideConfirmed){result.reason='The saved source identifies an outside-attendee count. It cannot be used as an in-house participation numerator.';return result;}
 if(!verified(unique)){result.reason=hasUnique?'The saved participant value, verification, source or timestamp is incomplete or incompatible.':'No verified unique-participant fact is saved. Legacy values and planning targets do not establish unique in-house attendance.';return result;}
 if(!inHouse)return result;
 result.participantLabel='Recorded unique in-house participants';
 if(!verified(occupancy)){result.reason='Verified event-date in-house occupancy is unavailable. Current occupancy is not substituted.';return result;}
 if(wrongDate(unique,event.date)||wrongDate(occupancy,event.date)){result.reason='A saved source names a different date. The count and occupancy are not comparable.';return result;}
 if(guestsInHouse===0){result.reason='Recorded event-date occupancy is zero; a participation percentage is undefined.';return result;}
 if(participants!>guestsInHouse!){result.reason='Recorded unique in-house participants exceed event-date occupancy. The evidence is incompatible; no percentage is clamped or published.';return result;}
 result.ratePct=Math.round(participants!/guestsInHouse!*10000)/100;result.reason='Recorded unique in-house participants divided by verified occupancy saved on this dated occurrence.';
 return result;
}
