import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
const {todayStanding,previousNightResults,nightDateLabel}=await import(new URL('../public/world-at-the-bar-history.mjs',import.meta.url).href);
const now='2026-11-02T18:00:00.000Z';
const history=()=>({version:1,zone:'America/Mexico_City',basis:'CONFIRMED_MANUAL_ADD_MINUS_UNDO',asOf:now,expiresAt:'2026-11-02T18:01:00.000Z',previousNights:[{date:'2026-11-01',status:'AVAILABLE',count:2,winners:[{country:'GB',count:2},{country:'IE',count:2},{country:'MX',count:2}]},{date:'2026-10-31',status:'NO_ENTRIES',count:0,winners:[]},{date:'2026-10-30',status:'UNAVAILABLE',count:null,winners:[]}]});
describe('today on the counter and paired TV',()=>{
 it('shows all confirmed co-leaders and clears the result at CDMX midnight',()=>{
  const summary={date:'2026-11-02',todayLeaders:{count:5,countries:['MX','GB','FR']}};
  expect(todayStanding(summary,now)).toMatchObject({count:5,winners:[{name:'France'},{name:'Mexico'},{name:'United Kingdom'}]});
  expect(todayStanding(summary,'2026-11-03T06:00:00Z')).toBeNull();
 });
 it('keeps no drinks distinct from missing or invalid daily results',()=>{
  const date='2026-11-02';
  expect(todayStanding({date,todayLeaders:{count:0,countries:[]}},now)).toEqual({count:0,winners:[]});
  for(const todayLeaders of [null,{count:3,countries:[]},{count:1,countries:['ZZ']},{count:1,countries:['GB','GB']}])expect(todayStanding({date,todayLeaders},now)).toBeNull();
 });
});
describe('previous three confirmed nights',()=>{
 it('uses readable date-only labels while preserving canonical keys and ordering',()=>{const nights=previousNightResults(history(),now);expect(nights.map((n:any)=>n.date)).toEqual(['2026-11-01','2026-10-31','2026-10-30']);expect(nights.map((n:any)=>nightDateLabel(n.date))).toEqual(['1 Nov 2026','31 Oct 2026','30 Oct 2026']);expect(nightDateLabel('2026-11-16')).toBe('16 Nov 2026');expect(nightDateLabel('2024-02-29')).toBe('29 Feb 2024');expect(nightDateLabel('2026-01-01')).toBe('1 Jan 2026')});
 it('does not shift a calendar label with the device time zone',()=>{const prior=process.env.TZ;try{for(const zone of ['Pacific/Honolulu','Pacific/Auckland']){process.env.TZ=zone;expect(nightDateLabel('2026-11-16')).toBe('16 Nov 2026');expect(nightDateLabel('2026-01-01')).toBe('1 Jan 2026')}}finally{if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior}});
 it('does not invent a date from missing, malformed or impossible evidence',()=>{for(const date of [null,undefined,'','2026-02-29','2026-04-31','2026-13-01','2026-11-00','0000-01-01','2026-11-16T00:00:00Z','16/11/2026'])expect(nightDateLabel(date)).toBe('Date unavailable')});
 it('shows every tied country with its flag, full name and date',()=>{const nights=previousNightResults(history(),now);expect(nights[0]).toMatchObject({date:'2026-11-01',count:2,winners:[{name:'United Kingdom',flag:'🇬🇧'},{name:'Ireland',flag:'🇮🇪'},{name:'Mexico',flag:'🇲🇽'}]});expect(nights[0].winners).toHaveLength(3)});
 it('keeps empty nights distinct from unavailable history, with no invented winner',()=>{const nights=previousNightResults(history(),now);expect(nights[1]).toMatchObject({status:'NO_ENTRIES',count:0,winners:[]});expect(nights[2]).toMatchObject({status:'UNAVAILABLE',count:null,winners:[]})});
 it.each([null,{}, {...history(),previousNights:[]}, {...history(),zone:'UTC'}, {...history(),basis:'LOCAL_TOTALS'}])('fails closed on unsupported snapshots',value=>{expect(previousNightResults(value,now).every((n:any)=>n.status==='UNAVAILABLE'&&n.count===null&&!n.winners.length)).toBe(true)});
 it('withdraws expired results and changes dates at actual CDMX midnight',()=>{expect(previousNightResults(history(),'2026-11-02T18:01:00Z').every((n:any)=>n.status==='UNAVAILABLE')).toBe(true);expect(previousNightResults(null,'2026-11-02T05:59:59.999Z')[0].date).toBe('2026-10-31');expect(previousNightResults(history(),'2026-11-03T06:00:00Z')[0]).toMatchObject({date:'2026-11-02',status:'UNAVAILABLE'})});
 it('rejects duplicate or wrong dates and malformed counts/countries',()=>{for(const change of [{date:'2026-11-02'},{count:-1},{winners:[{country:'ZZ',count:2}]},{winners:[{country:'IE',count:1}]},{winners:[{country:'IE',count:2},{country:'IE',count:2}]}]){const h=history();Object.assign(h.previousNights[0],change);expect(previousNightResults(h,now)[0].status).toBe('UNAVAILABLE')}});
 it('uses the same refreshed or reopened confirmed snapshot without modifying it',()=>{const h=history(),before=JSON.stringify(h);expect(previousNightResults(JSON.parse(before),now)).toEqual(previousNightResults(h,now));h.previousNights[0].winners=[{country:'MX',count:2}];expect(previousNightResults(h,now)[0].winners[0].name).toBe('Mexico');expect(JSON.stringify(JSON.parse(before))).toBe(before)});
 it('keeps one prize line and dated results outside controls, with no external flags or new polling',()=>{const html=readFileSync('src/server/assets/world-at-the-bar.html','utf8');expect(html).toContain('Tequila shots for the winning nationality');expect(html.indexOf('Tequila shots for the winning nationality')).toBeLessThan(html.indexOf('<dialog'));expect(html.match(/class="prize"/g)).toHaveLength(1);expect(html).toContain('id="nightWinners"');expect(html).toContain('Previous three nights · 00:00–00:00 CDMX');expect(html).toContain('for(const row of night.winners)');expect(html).toContain("date.dateTime=night.date");expect(html).toContain('/world-at-the-bar-flags.svg#');expect(html.match(/setInterval\(/g)).toHaveLength(2);expect(html).toContain('setInterval(renderClosing,1000)');expect(html).toContain('setInterval(()=>{renderStats();if(!document.hidden){void game.refresh();void historyFeed.refresh()}},15000)')});
});
