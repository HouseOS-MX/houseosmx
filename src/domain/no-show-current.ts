import type {GuestCase} from './types';
import {operatingDateFor} from './operating-day';

export type NoShowCurrentSource={propertyId:string;serviceDate:string;asOf:string;fresh:boolean;stays:Array<{reservationID:string;status:string;checkIn:string|null;checkOut:string|null}>};
export type NoShowCurrentContext={operatingDate:string|null;source?:NoShowCurrentSource|null;at?:string;sourceEstablished?:boolean};
export type NoShowCurrentAssessment={state:'CURRENT'|'RETAINED'|'UNCERTAIN';reason:string;sourceConflict?:boolean};
const date=(v:string|null|undefined):v is string=>Boolean(v&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v);
const status=(v:string)=>v.trim().toLowerCase().replace(/\s+/g,'_');
const arrived=new Set(['checked_in','checked_out','canceled','cancelled']);
const noShow=new Set(['no_show','no-show','noshow']);

/** Saved-only projection. Source absence is not a reservation outcome. A room
 * row cannot silently clear a reservation-level case; disagreements stay uncertain. */
export function noShowCurrentAssessment(row:GuestCase,context:NoShowCurrentContext):NoShowCurrentAssessment{
 const n=row.noShow,day=context.operatingDate,at=Date.parse(context.at||new Date().toISOString());
 const unknown=(reason:string,sourceConflict=false):NoShowCurrentAssessment=>({state:'UNCERTAIN',reason,...(sourceConflict?{sourceConflict:true}:{})});
 if(!n||!n.reservationID||typeof n.sourceStatus!=='string'||!n.sourceStatus.trim()||row.reservationID&&row.reservationID!==n.reservationID||!date(n.checkIn)||!Number.isFinite(at))return unknown('Arrival identity or dated source evidence is incomplete.');
 const observed=Date.parse(n.lastObservedAt||n.observedAt);
 if(!Number.isFinite(observed)||observed>at||!date(day))return unknown('Original arrival confirmation or House operating date is unavailable.');
 const recorded=status(n.sourceStatus),source=context.source;
 if(source?.fresh){
  const matching=source.stays.filter(s=>s.reservationID===n.reservationID);
  const exact=matching.filter(s=>s.checkIn===n.checkIn&&s.checkOut===n.checkOut);
  if(matching.length&&(!exact.length||exact.length!==matching.length||new Set(exact.map(s=>status(s.status))).size!==1||exact.some(s=>status(s.status)!==recorded)))
   return unknown('Source inconsistent: saved PMS stay/status evidence differs from the retained arrival observation. Reconcile the reservation and room scope; no outcome is inferred.',true);
 }
 if(arrived.has(recorded))return{state:'RETAINED',reason:'The recorded source changed to an arrived, departed or cancelled status. Original contact, payment, inventory and reservation outcomes still require review.'};
 if(n.checkIn<day&&(noShow.has(recorded)||date(n.checkOut)&&n.checkOut<day))return{state:'RETAINED',reason:'The prior arrival event has ended under its recorded dates/status. Outcome documentation remains unverified; this is not a current physical no-show.'};
 if(!(source?.fresh||context.sourceEstablished))return unknown('Current saved PMS evidence is unavailable, stale or for another operating window. Retained evidence is not renewed.');
 if(n.checkIn>day||n.checkIn===day&&!noShow.has(recorded))return unknown('The House operating-day arrival window has not passed; physical non-arrival is unconfirmed.');
 return{state:'CURRENT',reason:noShow.has(recorded)?'Cloudbeds-reported no-show for the current arrival window; physical absence and consequences still require human review.':'Overdue arrival — review required. Date and reservation status do not prove physical absence.'};
}

/** Existing five-minute source freshness, with its original clock. Allows the
 * current calendar PMS snapshot before 07:00 without advancing the House day. */
export function noShowSourceFromToday(snapshot:{ok?:boolean;property?:{id:string};date:string;asOf:string;arrivals:NoShowCurrentSource['stays'];inHouse:NoShowCurrentSource['stays'];departures:NoShowCurrentSource['stays'];sync?:{syncedAt:string;freshness?:string;source?:string;scope?:string;serviceDate?:string|null}}|null|undefined,operatingDate:string|null,at=new Date().toISOString(),failed=false):NoShowCurrentSource|null{
 if(!snapshot)return null;
 const now=Date.parse(at),asOf=Date.parse(snapshot.asOf),confirmed=Date.parse(snapshot.sync?.syncedAt||''),propertyId=snapshot.property?.id||'';
 const calendar=Number.isFinite(now)?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now)):null;
 const valid=!failed&&snapshot.ok===true&&propertyId==='8335835769864192'&&Number.isFinite(confirmed)&&confirmed<=now&&now-confirmed<=5*60_000&&Number.isFinite(asOf)&&asOf<=confirmed&&now-asOf<=5*60_000
  &&(!snapshot.sync?.freshness||snapshot.sync.freshness==='LIVE')&&(!snapshot.sync?.source||snapshot.sync.source==='CLOUDBEDS_PMS')&&(!snapshot.sync?.scope||snapshot.sync.scope===`canonical:${propertyId}:pms-today`)
  &&(!snapshot.sync?.serviceDate||snapshot.sync.serviceDate===snapshot.date)&&snapshot.date===calendar&&operatingDate===operatingDateFor(new Date(now))
  &&[snapshot.arrivals,snapshot.inHouse,snapshot.departures].every(rows=>Array.isArray(rows)&&rows.every(s=>s&&typeof s.reservationID==='string'&&Boolean(s.reservationID)&&typeof s.status==='string'&&Boolean(s.status.trim())&&(s.checkIn===null||typeof s.checkIn==='string')&&(s.checkOut===null||typeof s.checkOut==='string')));
 return{propertyId,serviceDate:snapshot.date,asOf:snapshot.asOf,fresh:valid,stays:valid?[...snapshot.arrivals,...snapshot.inHouse,...snapshot.departures]:[]};
}

/** Retained arrival history never removes a recorded material obligation. */
export function noShowCurrentObligation(row:GuestCase){return Boolean(row.containment||row.blockedUnitIds?.length||row.conduct||['RECOVERY_IN_PROGRESS','WAITING_OPS','FOLLOW_UP_PENDING'].includes(row.status)||row.guestOutcome==='NOT_RECOVERED'||row.followUpStatus==='DUE'||['high','critical'].includes(row.severity)||row.noShow?.paymentOutcome==='APPROVED_CHARGE_FAILED'||row.noShow?.inventoryOutcome==='HELD');}
export function retainedNoShowFollowUp(row:GuestCase,context:NoShowCurrentContext){return row.category==='No-show'&&row.status!=='RESOLVED'&&!noShowCurrentObligation(row)&&noShowCurrentAssessment(row,context).state==='RETAINED';}
