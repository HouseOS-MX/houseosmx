import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {operatingDateFor} from './operating-day';

export const WORLD_BAR_ZONE='America/Mexico_City';
export const WORLD_BAR_ENTITY='WORLD_AT_BAR';
// Same ISO directory as the preserved v4 game; a parity test guards this boundary.
export const WORLD_BAR_COUNTRIES=new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
export const worldBarScope=(propertyId:string)=>`world-at-bar:${propertyId}`;
export const canReadWorldBarActivity=(profile:AccessProfile)=>hasPermission(profile,'BAR_TEAM_MANAGE')||hasPermission(profile,'BAR_PERFORMANCE_VIEW')||(hasPermission(profile,'BAR_VIEW')&&hasPermission(profile,'SYSTEM_AUDIT_VIEW'));
export function worldBarAuthority(profile:AccessProfile,propertyId:string){
 const property=hasPropertyAccess(profile,propertyId);
 return {play:property&&hasPermission(profile,'BAR_GAME_VIEW'),report:property&&canReadWorldBarActivity(profile)};
}
export type WorldBarActor={id:string;name:string};
export type WorldBarCommand={requestId:string;action:'OPEN'|'ADD'|'UNDO'|'NEW_GAME'|'EXTEND_CLOSING';expectedActorId:string;gameId:string|null;country?:string;entryId?:string;closingDate?:string;expectedClosingAt?:string};
export type WorldBarEntry={id:string;country:string;at:string;actorUserId:string;actorName:string;undoneAt?:string};
type DayCounts={countries:Record<string,number>;hours:Record<string,number>};
export type WorldBarState={version:1;game:{id:string;startedAt:string;entries:WorldBarEntry[]};archivedGames:number;month:string;days:Record<string,DayCounts>;closing?:{date:string;deadline:string}};
export type WorldBarEvent={version:1;action:WorldBarCommand['action'];gameId:string;actorUserId:string;actorName:string;country?:string;entryId?:string;effectiveAt:string;commandHash:string;revision:number;previousGameId?:string;closingDate?:string;previousClosingAt?:string;closingAt?:string};
export class WorldBarError extends Error{constructor(message:string,public status=400){super(message)}}
export const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function parseWorldBarCommand(input:unknown):WorldBarCommand{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new WorldBarError('A game action is required.');
 const v=input as Record<string,unknown>;
 if(Object.keys(v).some(k=>!['requestId','action','expectedActorId','gameId','country','entryId','closingDate','expectedClosingAt'].includes(k)))throw new WorldBarError('Unsupported game action fields.');
 if(!uuid(v.requestId)||typeof v.expectedActorId!=='string'||!v.expectedActorId||!(v.gameId===null||uuid(v.gameId))||!['OPEN','ADD','UNDO','NEW_GAME','EXTEND_CLOSING'].includes(String(v.action)))throw new WorldBarError('Invalid game action.');
 if(v.action!=='OPEN'&&!uuid(v.gameId))throw new WorldBarError('Load the shared game before recording.');
 if(v.action==='ADD'&&(typeof v.country!=='string'||!WORLD_BAR_COUNTRIES.has(v.country)))throw new WorldBarError('Choose a country from the game directory.');
 if(v.action==='UNDO'&&!uuid(v.entryId))throw new WorldBarError('Undo must identify one recorded entry.');
 if(v.action==='EXTEND_CLOSING'&&(typeof v.closingDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.closingDate)||typeof v.expectedClosingAt!=='string'||!Number.isFinite(Date.parse(v.expectedClosingAt))))throw new WorldBarError('Load the confirmed closing time before extending it.');
 return {requestId:v.requestId,action:v.action as WorldBarCommand['action'],expectedActorId:v.expectedActorId,gameId:v.gameId as string|null,...(v.action==='ADD'?{country:v.country as string}:{}),...(v.action==='UNDO'?{entryId:v.entryId as string}:{}),...(v.action==='EXTEND_CLOSING'?{closingDate:v.closingDate as string,expectedClosingAt:v.expectedClosingAt as string}:{})};
}
const clock=new Intl.DateTimeFormat('en-CA',{timeZone:WORLD_BAR_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function worldBarParts(at:string){const parts=Object.fromEntries(clock.formatToParts(new Date(at)).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));return {date:`${parts.year}-${parts.month}-${parts.day}`,hour:`${parts.hour}:00`,elapsedHours:Number(parts.hour)+Number(parts.minute)/60+Number(parts.second)/3600};}
export function decodeWorldBarState(value:unknown):WorldBarState{
 const s=value as WorldBarState;
 if(!s||s.version!==1||!uuid(s.game?.id)||!Number.isFinite(Date.parse(s.game.startedAt))||!Array.isArray(s.game.entries)||s.game.entries.length>5000||!Number.isSafeInteger(s.archivedGames)||s.archivedGames<0||!/^\d{4}-\d{2}$/.test(s.month)||!s.days||typeof s.days!=='object')throw new WorldBarError('Shared game data is unavailable. Existing history was not replaced.',503);
 const ids=new Set<string>();for(const e of s.game.entries){if(!uuid(e.id)||ids.has(e.id)||!WORLD_BAR_COUNTRIES.has(e.country)||!Number.isFinite(Date.parse(e.at))||typeof e.actorUserId!=='string'||!e.actorUserId||typeof e.actorName!=='string'||(e.undoneAt&&!Number.isFinite(Date.parse(e.undoneAt))))throw new WorldBarError('Shared game history is invalid; recording is paused.',503);ids.add(e.id);}
 for(const [date,day] of Object.entries(s.days)){if(!new RegExp('^'+s.month+'-\\d{2}$').test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date||!day?.countries||!day.hours||Object.keys(day.countries).some(c=>!WORLD_BAR_COUNTRIES.has(c))||Object.keys(day.hours).some(h=>!/^([01]\d|2[0-3]):00$/.test(h))||Object.values({...day.countries,...day.hours}).some(n=>!Number.isSafeInteger(n)||n<0))throw new WorldBarError('Shared game totals are invalid; recording is paused.',503);}
 if(s.closing&&(!Number.isFinite(Date.parse(s.closing.deadline))||Date.parse(s.closing.deadline)<Date.parse(worldBarWindow(s.closing.date,'00:00','23:00').to)))throw new WorldBarError('The shared closing time is invalid; existing history was preserved.',503);
 return s;
}
export function prepareWorldBar(state:WorldBarState|null,command:WorldBarCommand,actor:WorldBarActor,at:string,eventId:string,commandHash:string,revision:number){
 if(command.expectedActorId!==actor.id)throw new WorldBarError('The signed-in account changed. The earlier action was not submitted for this account.',409);
 const part=worldBarParts(at),month=part.date.slice(0,7);
 const next:WorldBarState=state?structuredClone(state):{version:1,game:{id:eventId,startedAt:at,entries:[]},archivedGames:0,month,days:{}};
 if(command.action!=='OPEN'&&command.gameId!==next.game.id)throw new WorldBarError('Another device started a new shared game. This action was not counted. Refresh and review before recording.',409);
 if(next.month!==month){next.month=month;next.days={};}
 const event:WorldBarEvent={version:1,action:command.action,gameId:next.game.id,actorUserId:actor.id,actorName:actor.name,effectiveAt:at,commandHash,revision};
 const adjust=(country:string,stamp:string,amount:number)=>{const p=worldBarParts(stamp);if(p.date.slice(0,7)!==month)return;const day=next.days[p.date]??={countries:{},hours:{}};for(const [map,key] of [[day.countries,country],[day.hours,p.hour]] as const){map[key]=(map[key]||0)+amount;if(map[key]<0)throw new WorldBarError('Shared totals require reconciliation. Recording is paused.',503);}};
 if(command.action==='ADD'){
  if(next.game.entries.length>=5000)throw new WorldBarError('This game reached its safety bound. Start a new shared game; all recorded history is preserved.',409);
  next.game.entries.push({id:eventId,country:command.country!,at,actorUserId:actor.id,actorName:actor.name});event.country=command.country;event.entryId=eventId;adjust(command.country!,at,1);
 }
 if(command.action==='UNDO'){
  const entry=next.game.entries.find(e=>e.id===command.entryId);
  if(!entry||entry.actorUserId!==actor.id)throw new WorldBarError('You can undo only your own specific entry in the current game.',403);
  if(entry.undoneAt)throw new WorldBarError('That entry is already reversed. Nothing else was undone.',409);
  entry.undoneAt=at;event.entryId=entry.id;event.country=entry.country;event.effectiveAt=entry.at;adjust(entry.country,entry.at,-1);
 }
 if(command.action==='NEW_GAME'){event.previousGameId=next.game.id;next.game={id:eventId,startedAt:at,entries:[]};next.archivedGames++;event.gameId=eventId;}
 if(command.action==='EXTEND_CLOSING'){
  const closing=worldBarClosing(next,at);
  if(command.closingDate!==closing.date||command.expectedClosingAt!==closing.deadline)throw new WorldBarError('The closing time changed. Refresh and review before extending it again.',409);
  const deadline=new Date(Math.max(Date.parse(at),Date.parse(closing.deadline))+5*60_000).toISOString();
  next.closing={date:closing.date,deadline};Object.assign(event,{closingDate:closing.date,previousClosingAt:closing.deadline,closingAt:deadline});
 }
 return {state:next,event};
}
const sum=(values:Record<string,number>)=>Object.values(values).reduce((a,b)=>a+b,0);
/** Closing is a display/control deadline, independent of game and calendar-day reporting. */
export function worldBarClosing(state:WorldBarState|null,at:string){
 // Keep the named bar night through midnight using the existing CDMX day boundary.
 // Explicit staff extensions remain authoritative, including legacy 23:00 nights.
 const date=operatingDateFor(new Date(at)),saved=state?.closing;
 if(saved&&(saved.date===date||Date.parse(saved.deadline)>Date.parse(at)))return {...saved};
 const end=['23:00','23:00','00:00','23:00','00:00','00:00','00:00'][new Date(date+'T12:00:00Z').getUTCDay()];
 return {date,deadline:worldBarWindow(date,'00:00',end).to};
}
export function projectWorldBar(state:WorldBarState|null,revision:number,actor:WorldBarActor,at:string){
 const p=worldBarParts(at),days=state?.month===p.date.slice(0,7)?state.days:{},today=days[p.date]??{countries:{},hours:{}},entries=state?.game.entries.filter(e=>!e.undoneAt)??[],counts:Record<string,number>={};for(const e of entries)counts[e.country]=(counts[e.country]||0)+1;
 const monthCountries=new Set(Object.values(days).flatMap(d=>Object.entries(d.countries).filter(([,n])=>n>0).map(([c])=>c))),peak=Object.entries(today.hours).filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
 // The game can span midnight or restart mid-day. Use the same CDMX totals as Today's total.
 const high=Math.max(0,...Object.values(today.countries));
 const todayLeaders={count:high,countries:Object.keys(today.countries).filter(code=>high>0&&today.countries[code]===high).sort()};
 return {revision,asOf:at,viewer:actor,closing:worldBarClosing(state,at),game:state?{id:state.game.id,startedAt:state.game.startedAt,counts,latestCountry:entries.at(-1)?.country??null}:null,undoEntryId:entries.findLast(e=>e.actorUserId===actor.id)?.id??null,archivedGames:state?.archivedGames??0,summary:{date:p.date,month:p.date.slice(0,7),hour:p.hour,today:sum(today.countries),todayLeaders,thisHour:today.hours[p.hour]||0,pace:p.elapsedHours>0?sum(today.countries)/p.elapsedHours:null,peak:peak?{hour:peak[0],count:peak[1]}:null,monthTotal:Object.values(days).reduce((n,d)=>n+sum(d.countries),0),monthCountries:monthCountries.size}};
}
export function worldBarWindow(date:string,start='00:00',end='00:00'){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date||![start,end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))throw new WorldBarError('Choose a valid date and reporting window.');
 const nextDate=new Date(Date.parse(date+'T12:00:00Z')+86400000).toISOString().slice(0,10),endDate=end<=start?nextDate:date;
 const local=(day:string,time:string)=>{const desired=Date.parse(day+'T'+time+':00Z');let utc=desired;for(let i=0;i<3;i++){const parts=Object.fromEntries(clock.formatToParts(new Date(utc)).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));const rendered=Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);utc+=desired-rendered;}return new Date(utc).toISOString();};
 return {date,start,end,endDate,zone:WORLD_BAR_ZONE,from:local(date,start),to:local(endDate,end)};
}
