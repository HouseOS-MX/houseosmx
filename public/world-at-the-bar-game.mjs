// Device-local manual game. Undated v3 totals never become dated reporting facts.
export const KEY = 'houseos-world-at-the-bar-v4';
export const LEGACY_KEY = 'houseos-world-at-the-bar-v3';
export const ZONE = 'America/Mexico_City';
export const DEFAULTS = ['MX','US','GB','DE','FR','BR','AU','CA','JP','DK'];
const codes = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
const names = new Intl.DisplayNames(['en'], {type:'region'});
const overrides = {GB:'United Kingdom',US:'United States',CZ:'Czech Republic',TR:'Turkey',KR:'South Korea',RU:'Russia',VN:'Vietnam'};
// Static geographic decoration for the original continent scoreboard, not guest evidence.
// UN M49 regions: https://unstats.un.org/unsd/methodology/m49/ (North America includes Central America and Caribbean).
const continentGroups = {
 'Africa':'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW IO TF',
 'Europe':'AX AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG VA HU IS IE IM IT JE LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SJ SE CH UA GB',
 'North America':'AI AG AW BS BB BZ BM BQ CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR BL KN LC MF PM VC SX TT TC US VG VI',
 'South America':'AR BO BV BR CL CO EC FK GF GY PY PE GS SR UY VE',
 'Asia':'AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KP KR KW KG LA LB MO MY MV MN MM NP OM PK PS PH QA SA SG LK SY TW TJ TH TL TR TM AE UZ VN YE',
 'Oceania':'AS AU CC CK CX FJ PF GU HM KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV UM VU WF',
 'Antarctica':'AQ'
};
const continentByCode = new Map(Object.entries(continentGroups).flatMap(([name,countries])=>countries.split(' ').map(code=>[code,name])));
export const continent = value => continentByCode.get(country(value)?.code) || 'Other / undated label';
export function continentStandings(rankings) {
 const counts=new Map();for(const row of rankings){const name=continent(row.code);counts.set(name,(counts.get(name)||0)+row.count)}
 return [...counts].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
}
export const DIRECTORY = codes.map(code => ({code,name:overrides[code] || names.of(code),flag:[...code].map(char=>String.fromCodePoint(127397+char.charCodeAt(0))).join('')})).sort((a,b)=>a.name.localeCompare(b.name));
const key = value => typeof value === 'string' ? value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'') : '';
const aliases = {usa:'US',us:'US',unitedstatesofamerica:'US',american:'US',uk:'GB',greatbritain:'GB',british:'GB',england:'GB',scotland:'GB',wales:'GB',northernireland:'GB',mexican:'MX',deutschland:'DE',german:'DE',holland:'NL',dutch:'NL',czechia:'CZ',turkiye:'TR',republicofkorea:'KR',korea:'KR',russianfederation:'RU',vietNam:'VN',cotedivoire:'CI',ivorycoast:'CI'};
const lookup = new Map(DIRECTORY.flatMap(row=>[[key(row.code),row],[key(row.name),row]]));
for (const [alias,code] of Object.entries(aliases)) lookup.set(key(alias),lookup.get(key(code)));
export const country = value => lookup.get(key(value)) || null;
export function searchCountries(query) {
 const text=key(query);if(!text)return [];
 const exact=country(query);
 return [...new Map([...(exact?[exact]:[]),...DIRECTORY.filter(row=>key(row.name).includes(text)||key(row.code)===text)].map(row=>[row.code,row])).values()];
}
const identifier = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const iso = value => {const date=new Date(value);if(!Number.isFinite(date.getTime()))throw new Error('The device clock is not valid. Entry not counted.');return date.toISOString()};
const session = now => ({id:identifier(),startedAt:iso(now),entries:[],legacyCounts:{}});
export function blank(now=new Date()) {return {version:4,revision:0,active:session(now),archives:[],pinned:[],pauseMotion:false,legacyV3Raw:null}}
const positive = value => typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
export function legacyCounts(raw) {
 const out=Object.create(null);if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
 for(const [name,value] of Object.entries(raw)) if(positive(value)){const normalized=country(name)?.code||name;out[normalized]=(out[normalized]||0)+value}
 return out;
}
export function migrateV3(raw,now=new Date()) {
 const state=blank(now);state.legacyV3Raw=raw;
 let legacy;try{legacy=JSON.parse(raw)}catch{return {state,warning:'Legacy data could not be read. Its original v3 record is preserved; no dated history was invented.'}}
 if(legacy?.version!==3)return {state,warning:'Unrecognized legacy record preserved unchanged; no totals were imported.'};
 state.active.legacyCounts=legacyCounts(legacy.counts);
 state.pinned=[...new Set((Array.isArray(legacy.quick)?legacy.quick:[]).map(value=>country(value)?.code).filter(Boolean))];
 return {state,warning:Object.keys(state.active.legacyCounts).length?'Legacy totals retained without timestamps. They are excluded from Today and This month.':''};
}
export function validateState(value) {
 if(!value||value.version!==4||!Number.isSafeInteger(value.revision)||value.revision<0||!Array.isArray(value.archives)||!Array.isArray(value.pinned)||value.pinned.some(code=>!country(code)))throw new Error('Saved game is unreadable. Existing data has not been overwritten.');
 const ids=new Set();
 for(const game of [value.active,...value.archives]){
  if(!game?.id||!Number.isFinite(Date.parse(game.startedAt))||!Array.isArray(game.entries)||!game.legacyCounts||typeof game.legacyCounts!=='object')throw new Error('Saved session is unreadable. Existing data has not been overwritten.');
  for(const entry of game.entries){if(!entry?.id||ids.has(entry.id)||!country(entry.country)||!Number.isFinite(Date.parse(entry.at))||(entry.undoneAt&&!Number.isFinite(Date.parse(entry.undoneAt))))throw new Error('Saved entry is unreadable. Existing data has not been overwritten.');ids.add(entry.id)}
  if(Object.values(game.legacyCounts).some(count=>!positive(count)))throw new Error('Saved legacy totals are unreadable. Existing data has not been overwritten.');
 }
 return value;
}
export function load(storage,now=new Date()) {
 try{
  const raw=storage.getItem(KEY);
  if(raw!==null)return {state:validateState(JSON.parse(raw)),raw,warning:''};
  const old=storage.getItem(LEGACY_KEY);
  return {...(old===null?{state:blank(now),warning:''}:migrateV3(old,now)),raw:null};
 }catch{return {state:null,raw:null,warning:'Saved game or device storage is unavailable. Nothing was erased. Recording is blocked until storage can be read.'}}
}
export function persist(storage,state,expectedRaw) {
 if(storage.getItem(KEY)!==expectedRaw)throw new Error('Another tab changed this device game. Reload before recording more; this tap was not counted.');
 const raw=JSON.stringify(validateState(state));storage.setItem(KEY,raw);if(storage.getItem(KEY)!==raw)throw new Error('Device storage did not confirm the save.');return raw;
}
const copy = state => JSON.parse(JSON.stringify(state));
export function addEntry(state,value,now=new Date(),entryId=identifier(),pinSelection=false) {
 const row=country(value);if(!row)throw new Error('Choose a country from the directory.');
 if([state.active,...state.archives].some(game=>game.entries.some(entry=>entry.id===entryId)))return state;
 const next=copy(state);next.active.entries.push({id:entryId,country:row.code,at:iso(now)});if(pinSelection&&!next.pinned.includes(row.code))next.pinned=[row.code,...next.pinned];next.revision++;return next;
}
export function undo(state,now=new Date()) {
 const index=state.active.entries.findLastIndex(entry=>!entry.undoneAt);if(index<0)return state;
 const next=copy(state);next.active.entries[index].undoneAt=iso(now);next.revision++;return next;
}
export function newGame(state,now=new Date()) {
 const next=copy(state);next.archives.push({...next.active,archivedAt:iso(now)});next.active=session(now);next.revision++;return next;
}
export function pin(state,value) {
 const row=country(value);if(!row)throw new Error('Choose a country from the directory.');
 const next=copy(state);next.pinned=next.pinned.includes(row.code)?next.pinned.filter(code=>code!==row.code):[row.code,...next.pinned];next.revision++;return next;
}
export function clearHistory(state,now=new Date()) {
 const next=blank(now);next.revision=state.revision+1;next.pauseMotion=state.pauseMotion;return next;
}
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function localParts(value=new Date()) {return Object.fromEntries(dateFormat.formatToParts(new Date(value)).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]))}
const dateKey = parts => `${parts.year}-${parts.month}-${parts.day}`;
export function stats(state,now=new Date()) {
 const clock=localParts(now),date=dateKey(clock),month=date.slice(0,7),hour=`${clock.hour}:00`;
 const active=state.active.entries.filter(entry=>!entry.undoneAt),all=[state.active,...state.archives].flatMap(game=>game.entries).filter(entry=>!entry.undoneAt);
 const currentCounts={...state.active.legacyCounts};for(const entry of active)currentCounts[entry.country]=(currentCounts[entry.country]||0)+1;
 const rankings=Object.entries(currentCounts).map(([code,count])=>({...(country(code)||{code,name:code,flag:'🌐'}),count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
 const dated=all.map(entry=>({...entry,local:localParts(entry.at)})),today=dated.filter(entry=>dateKey(entry.local)===date),monthly=dated.filter(entry=>dateKey(entry.local).startsWith(month));
 const hours={};for(const entry of today){const label=`${entry.local.hour}:00`;hours[label]=(hours[label]||0)+1}
 const peak=Object.entries(hours).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
 const elapsedHours=Number(clock.hour)+Number(clock.minute)/60+Number(clock.second)/3600;
 const leaders=rankings.filter(row=>row.count===rankings[0]?.count),latest=active.at(-1);
 return {date,month,hour,total:rankings.reduce((sum,row)=>sum+row.count,0),countries:rankings.length,rankings,leaders,latest:latest?country(latest.country):null,today:today.length,thisHour:hours[hour]||0,pace:elapsedHours>0?today.length/elapsedHours:null,peak:peak?{hour:peak[0],count:peak[1]}:null,monthTotal:monthly.length,monthCountries:new Set(monthly.map(entry=>entry.country)).size,legacyTotal:Object.values(state.active.legacyCounts).reduce((sum,count)=>sum+count,0),archiveCount:state.archives.length};
}
export function suggestions(payload,now=new Date()) {
 const summary=payload?.guestCountriesRepresented;
 if(payload?.ok!==true||payload.retained!==true||payload.date!==dateKey(localParts(now))||!summary||!Array.isArray(summary.countries))return [];
 const counts=new Map();for(const item of summary.countries){const row=country(item.code)||country(item.name);if(row&&positive(item.count))counts.set(row.code,(counts.get(row.code)||0)+item.count)}
 return [...counts].map(([code,count])=>({...country(code),count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
}
export function quickCountries(state,house=[],hasRetained=house.length>0) {
 const ranked=hasRetained?[...house].sort((a,b)=>b.count-a.count||(country(a.code)?.name||'').localeCompare(country(b.code)?.name||'')):[];
 const selected=[...new Set([...ranked.map(row=>row.code),...state.pinned,...(hasRetained?[]:DEFAULTS)])];
 return selected.map(country).filter(Boolean);
}
