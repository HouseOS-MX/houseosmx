import {briefBirthdayData} from './daily-brief-birthdays';
import type {PublishedDailyHouseBrief} from '@/server/published-daily-house-brief';
import type {GuestCase} from '@/domain/types';
import {guestMomentKey} from '@/domain/guest-moments';
import {tomorrowBirthdayObservationAssignment} from '@/domain/daily-brief-birthday-assignment';

export type BriefReadiness={state:'READY'|'NOT_READY'|'INCOMPLETE';required:number;gaps:number;unassigned:number;missing:number;blocked:number;dependencies:number;incompleteOutcomes:number;otherIncomplete:number;readyBy:string|null;standardVersion:number|null;authority:'PINNED_ACTIVITY_STANDARD'|'APPROVED_EXECUTION_BRIEF'|'UNRESOLVED'};
export type BriefOperationalSources={unresolvedOccupants:number;unmappedUnits?:number;conflictingBeds:string[];currentNoShows:{count:number;owners:string[]};coverageIssues:string[]};
export type BriefCommitment={outcome:string;owner:string;deadline:string;source:'EVENT_READINESS'|'GUEST_MOMENT_DECISION'|'BIRTHDAY_OBSERVATION_POLICY'|'BRIEF_COVERAGE_POLICY'|'OCCUPANCY_RECONCILIATION'};
export type DailyBriefOperationalView={version:1;sections:Array<{title:string;paragraphs:string[]}>;successConditions:string[];commitments:BriefCommitment[]};

const internal=/\b(?:work-ACT|ACT-rec|PERSON-|REQ-|requirement:|UNASSIGNED:|INCOMPLETE:|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
/** Source labels may contain implementation diagnostics. Never turn those into speech. */
export const briefHumanText=(value:string|null|undefined)=>value?.trim()&&!internal.test(value)?value.trim():null;
const firstName=(name:string)=>name.trim().split(/\s+/)[0]||name;
const nextDay=(date:string)=>new Date(Date.parse(`${date}T00:00:00Z`)+86_400_000).toISOString().slice(0,10);
const localTime=(value:string,date:string)=>{
 if(!/^\d{4}-\d{2}-\d{2}T/.test(value))return value;
 const parsed=new Date(value),day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(parsed);
 const time=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(parsed);
 return day===date?time:`${day} ${time}`;
};
const category=(title:string)=>title.split(' · ',1)[0].trim().toLowerCase();
function returningGuestSummary(brief:PublishedDailyHouseBrief){
 const guests=(brief.data?.guests?.returningGuests??[]).filter(row=>(!row.checkIn||row.checkIn.slice(0,10)<=brief.date)&&(!row.checkOut||row.checkOut.slice(0,10)>=brief.date));
 if(!guests.length)return null;
 const prefix=`${guests.length} returning guest${guests.length===1?' is':'s are'} positively identified`;
 return{prefix,withNames:`${prefix}: ${guests.map(row=>`${briefHumanText(row.guestName)||'name unavailable'}${row.returningHistory?.retained?` (prior-stay evidence last confirmed ${row.returningHistory.confirmedAt}; history not current)`:''}`).join(', ')}`};
}

/** Fill the old display omission from this edition's saved guests only.
 * Keep its count, other narrative, source clocks and canonical publication intact. */
export function dailyBriefDisplayView(brief:PublishedDailyHouseBrief):DailyBriefOperationalView{
 const view=brief.operationalView??composeDailyBrief(brief),returning=returningGuestSummary(brief);
 if(!returning)return view;
 return{...view,sections:view.sections.map(section=>section.title==='Guest intelligence and opportunities.'?{...section,paragraphs:section.paragraphs.map(text=>text.startsWith(`${returning.prefix}.`)?returning.withNames+text.slice(returning.prefix.length):text)}:section)};
}

/** Arrival event history is not current No-show demand. An ongoing, unresolved
 * non-arrival may still affect today's inventory; ended prior arrivals do not. */
export function currentBriefNoShows(cases:GuestCase[],date:string,stays:Array<{reservationID:string;status:string}>=[]){
 const sourceByReservation=new Map(stays.map(stay=>[stay.reservationID,stay]));
 const current=cases.filter(row=>{
  const n=row.noShow;if(!n||row.status==='RESOLVED'||!n.checkIn||n.checkIn>date)return false;
  const status=n.sourceStatus.toLowerCase().replace(/\s+/g,'_');
  const freshStatus=sourceByReservation.get(n.reservationID)?.status.toLowerCase().replace(/\s+/g,'_');
  if(freshStatus&&['checked_in','checked_out','cancelled','canceled'].includes(freshStatus))return false;
  if(['checked_in','checked_out','cancelled','canceled'].includes(status))return false;
  if(n.checkIn===date)return true;
  return Boolean(n.checkOut&&n.checkOut>=date&&!['no_show','no-show','noshow'].includes(status));
 });
 return{count:new Set(current.map(row=>row.noShow!.reservationID)).size,owners:[...new Set(current.map(row=>briefHumanText(row.guestOwner)).filter((owner):owner is string=>Boolean(owner)))]};
}

function retainedSources(brief:PublishedDailyHouseBrief):BriefOperationalSources{
 const exceptions=brief.data.exceptions;
 const conflicts=exceptions.filter(row=>category(row.title)==='conflicting current occupancy').flatMap(row=>{
  const match=row.title.match(/·\s*0*(\d+)\s*·.*?\bBed\s+(\d+)/i);return match?[`${match[1]}-${match[2]}`]:[];
 });
 return{unresolvedOccupants:exceptions.filter(row=>category(row.title)==='current occupant state unresolved').length,conflictingBeds:[...new Set(conflicts)],currentNoShows:{count:0,owners:[]},coverageIssues:[]};
}

/** One bounded, deterministic composition layer over the existing publication.
 * It owns attention and language only; it cannot write operational truth. */
export function composeDailyBrief(brief:PublishedDailyHouseBrief):DailyBriefOperationalView{
 const {today,turnover,guests,programming,coverage,guestMoments}=briefBirthdayData(brief.data,brief.date);
 const sources=brief.data.operationalSources??retainedSources(brief);
 const sections:DailyBriefOperationalView['sections']=[],successConditions:string[]=[],commitments:BriefCommitment[]=[];
 const section=(title:string,paragraphs:string[])=>sections.push({title,paragraphs});
 const commit=(outcome:string,owner:string|null|undefined,deadline:string|null|undefined,source:BriefCommitment['source'])=>{
  const humanOwner=briefHumanText(owner),humanDeadline=briefHumanText(deadline),humanOutcome=briefHumanText(outcome);
  if(humanOwner&&humanDeadline&&humanOutcome)commitments.push({outcome:humanOutcome,owner:humanOwner,deadline:localTime(humanDeadline,brief.date),source});
 };
 if(today){
  const c=today.counts,planned=turnover?.plannedUnits??c.departureUnits,pending=turnover?.pendingDepartureUnits??c.pendingDepartureUnits,released=turnover?.releasedUnits??0;
  section('House today.',[
   `We have ${c.inHouseGuests} guests in house, ${c.arrivalUnits} scheduled arrivals and ${c.departureUnits} scheduled departures. Cleaning is planning for ${planned} turnovers. ${planned>0?'Today is turnover-heavy: pressure will build as departures release beds.':'There is no planned departure-turnover load in this picture.'}`,
   `${c.vacantDirtyUnits} vacant-dirty beds are already available to Cleaning. ${pending} planned departures are still in house and ${released} have released to Cleaning${turnover?.extendedUnits?`; ${turnover.extendedUnits} have extended`:''}. Work the available inventory first while preparing for the remaining load. Front Desk needs to keep departure status truthful; a planned departure is not permission to release an occupied bed.`,
   'Keep the handoff between Front Desk and Cleaning clear as the day moves. Raise anything likely to delay a bed before the next arrival is affected, and keep arrival readiness tied to confirmed physical inventory. The aim is a controlled flow of ready beds through the day, with no avoidable late surprises.'
  ]);
  if(planned>0)successConditions.push('Turnover flow stays controlled: released beds are ready for their next arrivals, and likely delays are raised early.');
 }else section('House today.',['The published house count is unavailable. Confirm current arrivals, departures and physical inventory before relying on a turnover plan.']);

 const intelligence:string[]=[];
 if(guests){
  const makeup=guests.guestCountriesRepresented;
  intelligence.push(makeup?`House makeup: ${makeup.representedGuests} / ${makeup.totalGuests} guests represented · ${makeup.uniqueCountries} countries · ${makeup.unknownGuests} unresolved.`:'House makeup: country context was unavailable in the published morning picture.');
  const gaps:string[]=[];
  if(guests.guestDataCoverage.dobUnknown!==null&&guests.guestDataCoverage.dobUnknown>0)gaps.push(`${guests.guestDataCoverage.dobUnknown} dates of birth are still missing`);
  if(makeup&&makeup.unknownGuests>0)gaps.push(`${makeup.unknownGuests} guests have no confirmed country context`);
  if(gaps.length){
   intelligence.push(`There are useful guest-context gaps we can close naturally during today's interactions: ${gaps.join('; ')}. Front Desk can learn what is relevant while welcoming or helping someone. Keep it conversational, respect what guests choose to share, and record the context that helps the next person care for them.`);
   successConditions.push('Useful guest-context gaps are closed naturally where guests choose to share, and meaningful observations reach the team.');
  }
  const returning=returningGuestSummary(brief);
  if(returning)intelligence.push(`${returning.withNames}. Use that history to make the welcome personal and learn what matters on this visit.${guests.returningGuestsStatus==='PARTIAL'?' History coverage is partial; this is not a complete returning-guest list.':''}`);
  if(guests.guestDataCoverage.dobCoverageStatus==='PARTIAL')intelligence.push(`DOB coverage is currently partial: ${guests.guestDataCoverage.dobKnown} confirmed DOBs, ${guests.guestDataCoverage.dobIdentifiedMissing??0} identified missing, and ${guests.guestDataCoverage.dobUnresolved??'an unresolved number of'} unresolved DOB states. The exact total missing count is not established; unobserved profiles are a source condition, not a Front Desk capture failure.`);
  else if(guests.guestDataCoverage.dobCoverageStatus==='UNAVAILABLE')intelligence.push('The date-of-birth coverage count is unavailable; there is no reliable missing-DOB total to announce. Use confirmed Guest Moments for birthday action.');
 }else intelligence.push('Guest intelligence is unavailable in this publication. Keep normal hospitality going; do not treat missing source coverage as proof that no guest moments exist.');
 section('Guest intelligence and opportunities.',intelligence);

 const moments:string[]=[];
 const birthdayGuests=new Map((guests?.upcomingBirthdays??[]).map(guest=>[guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),guest]));
 for(const record of Object.values(guestMoments)){
  if(record.kind!=='BIRTHDAY'||record.completion||!record.birthdayDate||![brief.date,nextDay(brief.date)].includes(record.birthdayDate.slice(0,10)))continue;
  const key=guestMomentKey(record.reservationID,record.guestID,record.guestName);
  if(!birthdayGuests.has(key))birthdayGuests.set(key,{reservationID:record.reservationID,guestID:record.guestID,guestName:record.guestName,birthdayInDays:record.birthdayDate.slice(0,10)===brief.date?0:1,checkIn:record.sourceFacts?.checkIn??null,checkOut:record.sourceFacts?.checkOut??null} as NonNullable<typeof guests>['upcomingBirthdays'][number]);
 }
 for(const guest of birthdayGuests.values()){
  if(![0,1].includes(guest.birthdayInDays??-1)||guest.checkIn&&guest.checkIn.slice(0,10)>brief.date||guest.checkOut&&guest.checkOut.slice(0,10)<brief.date)continue;
  const name=briefHumanText(guest.guestName);if(!name)continue;
  const record=guestMoments[guestMomentKey(guest.reservationID,guest.guestID,guest.guestName)],decision=record?.decision;
  if(record?.completion||record&&['COMPLETED','PREFERS_NO_ATTENTION','MISSED','LATE_DISCOVERY'].includes(record.status))continue;
  if(guest.birthdayInDays===1&&!decision){
   const assignment=tomorrowBirthdayObservationAssignment(name);
   moments.push(`${name}'s birthday is tomorrow. Today is observation and recommendation day. Front Desk owns understanding what kind of recognition would actually fit ${firstName(name)} and bringing a recommendation by this evening. Do not promise anything yet.`);
   commit(assignment.label,assignment.owner,assignment.by,'BIRTHDAY_OBSERVATION_POLICY');
   successConditions.push(`${firstName(name)}'s birthday recommendation is ready this evening and reflects what the team has learned about the guest.`);
  }else if(decision){
   moments.push(`${name}'s birthday is ${guest.birthdayInDays===0?'today':'tomorrow'}. The recorded plan is ${briefHumanText(decision.plan)||'available in Guest Moments'}.${record.status==='AWAITING_APPROVAL'?' Approval is still pending; do not promise or execute unapproved recognition.':''}${briefHumanText(decision.owner)&&briefHumanText(decision.readyBy)?` ${decision.owner} owns readiness by ${localTime(decision.readyBy,brief.date)}.`:' Plan ownership or timing still needs confirmation in Guest Moments.'}`);
   commit(`${firstName(name)} birthday plan ready`,decision.owner,decision.readyBy,'GUEST_MOMENT_DECISION');
   successConditions.push(`${firstName(name)}'s birthday plan is ready at its agreed time, with any required approval established before execution.`);
  }else moments.push(`${name}'s birthday is today and no approved plan is recorded. House Lead and Front Desk need to decide what fits the guest before the Brief closes; do not promise an unapproved celebration.`);
 }
 if(moments.length)section('Guest moments.',moments);

 const programmes:string[]=[];
 for(const item of programming){
  const title=briefHumanText(item.title)||'Published activity',r=item.readiness;
  programmes.push(`${title} is ${Number(item.start.slice(0,2))>=17?'tonight':'today'}${briefHumanText(item.location)?` at ${item.location}`:''}, starting at ${item.start}. ${r?.authority==='PINNED_ACTIVITY_STANDARD'?`We are executing the approved Standard v${r.standardVersion}; the plan is governed in Event Command.`:r?.authority==='APPROVED_EXECUTION_BRIEF'?'The approved execution brief governs the plan.':'Approved execution authority could not be established; confirm it in Event Command.'}`);
  if(r){
   const gaps=[r.unassigned&&`${r.unassigned} unassigned actions`,r.missing&&`${r.missing} missing required actions`,r.blocked&&`${r.blocked} blocked actions`,r.dependencies&&`${r.dependencies} actions with unresolved blocking dependencies`,r.incompleteOutcomes&&`${r.incompleteOutcomes} incomplete required outcomes`,r.otherIncomplete&&`${r.otherIncomplete} source checks needing confirmation`].filter(Boolean);
   programmes.push(r.state==='READY'?`${title} is executable: ${r.required} required items, no governed gaps.`:`Readiness is ${r.state==='INCOMPLETE'?'incomplete':'not ready'}: ${r.required} required items, ${r.gaps} governed gaps${gaps.length?` — ${gaps.join('; ')}`:''}. ${briefHumanText(item.owner)&&r.readyBy?`${item.owner} owns executable readiness by ${localTime(r.readyBy,brief.date)}, before the ${item.start} start.`:'Readiness ownership or deadline is unavailable and needs confirmation.'} Use Event Command to close those gaps; bring any execution blocker forward while there is time to recover.`);
   if(r.state!=='READY'){commit(`${title} executable`,item.owner,r.readyBy,'EVENT_READINESS');successConditions.push(`${title} reaches executable readiness by its governed deadline, with execution blockers raised early.`);}
  }else programmes.push('Readiness was not captured in this retained publication. Check the correct occurrence in Event Command before treating it as ready.');
 }
 section('Programming today.',programmes.length?programmes:['No Activity or Event is published for today. Confirm any real programming before teams work from different plans.']);

 const lead=coverage.find(row=>row.function==='Management'||/house lead|manager on duty|house manager|\bmod\b/i.test(row.position));
 const missing=['Front Desk','Cleaning','Activities','Bar','Night'].filter(fn=>!coverage.some(row=>row.function===fn));
 const coverageGap=!coverage.length||!lead||missing.length>0||sources.coverageIssues.length>0;
 section('Coverage.',coverageGap?[
  !coverage.length?'Coverage is still unpublished. Before we leave this Brief, the House Lead and confirmed Front Desk, Cleaning, Activities, Bar and Night coverage must be clear.':`Coverage still needs confirmation${!lead?': the House Lead is missing':''}${missing.length?`${!lead?';':':'} ${missing.join(', ')} coverage is missing`:''}.`,
  ...sources.coverageIssues,
  'Confirm who is covering each required period and raise any incorrect information now. This is the point to settle the gaps so the teams leave with a usable day plan; the detailed roster stays in Schedule.'
 ]:['Required functions and the House Lead have published coverage. Raise any change or uncovered period through Schedule.']);
 if(coverageGap){successConditions.push('The House Lead and required department coverage are confirmed, with abnormal gaps settled.');commit('Coverage confirmed',lead?.person||'House Lead','before Brief closes','BRIEF_COVERAGE_POLICY');}

 const risks:string[]=[];
 if(sources.conflictingBeds.length){
  risks.push(`${sources.conflictingBeds.length} conflicting current occupancies require immediate reconciliation: ${sources.conflictingBeds.join(', ')}. Front Desk must establish one truthful occupant state for each affected bed before it is released or promised. These conflicts take priority over repetitive case updates because they affect the physical inventory we can safely use.`);
  commit('True occupancy conflicts reconciled','Front Desk','Resolve now','OCCUPANCY_RECONCILIATION');
 }
 if(sources.unresolvedOccupants)risks.push(`Front Desk still has departure-state reconciliation outstanding across ${sources.unresolvedOccupants} physical units. Confirm true occupancy before beds release to Cleaning. Keep that reconciliation in the operating queue; the Brief does not need each guest's case read aloud.`);
 if(sources.unmappedUnits)risks.push(`${sources.unmappedUnits} departure units still need an exact physical inventory assignment. Front Desk must confirm that mapping before any affected bed is released or promised.`);
 if(sources.conflictingBeds.length||sources.unresolvedOccupants)successConditions.push('True occupancy is reconciled; beds release only after confirmed departure and no conflict is carried into an arrival promise.');
 if(sources.currentNoShows.count)risks.push(`${sources.currentNoShows.count} current No-show reservations still need guest, payment and inventory resolution${sources.currentNoShows.owners.length?` — ${sources.currentNoShows.owners.join(' / ')} own them`:'. Canonical ownership needs confirmation'}. Follow the current cases without assuming a charge or inventing an inventory release.`);
 section('Risks that matter today.',risks.length?risks:['No material current occupancy or No-show exception was established in this publication. Keep ordinary open work with its canonical owner and raise new execution blockers promptly.']);

 const commercial=brief.data.exceptions.filter(row=>category(row.title)==='occupancy threshold').sort((a,b)=>a.title.localeCompare(b.title)).map(row=>{
  const summary=briefHumanText(row.summary),title=briefHumanText(row.title)||'Occupancy Threshold';
  return summary?`Occupancy Threshold · ${summary.replace(/ physical units/g,'').replace(/\.$/,'')}`:`${title} · detail unavailable`;
 });
 if(commercial.length){section('Commercial view.',[...commercial,'Forward occupancy remains below threshold and needs commercial ownership. No commercial action or deadline has been assigned by this Brief.']);successConditions.push('The forward occupancy risk has explicit commercial ownership, with action agreed by the responsible team.');}
 // Prefer pressure, birthday, programming, coverage and physical risk before
 // lower-attention opportunities; never expand a meeting with database volume.
 return{version:1,sections,successConditions:successConditions.slice(0,7),commitments:commitments.slice(0,7)};
}
