import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {collectCompanionDobs} from '@/server/shared-dob-capture';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {dobDay} from '@/server/daily-dob';
import {dobGuest,dobSnapshot,dobToday,date,at} from './fixtures/dob-population';

const lead=dobGuest('lead'),reservationID=lead.reservationID;
const companions=['first','second','third'].map(id=>dobGuest(id,null,{reservationID}));
const profiles=[lead,...companions],today=dobToday(profiles);
Object.assign(today.inHouse[0],{guestCount:5,checkIn:lead.checkIn,checkOut:lead.checkOut});
today.counts.inHouseGuests=5;
const read=vi.fn(async(input:URL)=>{
 const guestID=new URL(String(input)).searchParams.get('guestID');
 return Response.json({data:{guestID,birthDate:guestID==='first'?'1991-04-04':'1992-05-05'}});
});
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(at);vi.stubEnv('CLOUDBEDS_API_KEY','synthetic');vi.stubGlobal('fetch',read);read.mockClear()});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});

it('counts three matched companions once, keeps the fifth unresolved and never changes presence',async()=>{
 const snap=dobSnapshot([lead],{complete:false});
 snap.roster.departedGuestKeys=companions.map(g=>'g:'+g.guestID);
 snap.companionDobs=await collectCompanionDobs(today,profiles,[lead],[]);
 expect(read).toHaveBeenCalledTimes(3);
 const saved=JSON.parse(JSON.stringify(snap));
 const projection=projectCurrentDobCoverage(today,saved,profiles,at);
 expect(projection.coverage).toMatchObject({dobKnown:4,expectedGuests:5,dobIdentifiedMissing:0,dobUnresolved:1,coveragePct:80});
 expect(projection.guests.find(g=>g.guestID==='first')?.birthDate).toBe('1991-04-04');
 expect(dobDay(date,new Set([reservationID]),saved)).toMatchObject({guests:4,captured:4,partial:true});
 expect(dobDay(date,new Set(['other']),saved).captured).toBe(0);
 expect(saved.roster.guests).toEqual([lead]);
 expect(saved.birthdays.guests).toEqual([]);
 expect(JSON.stringify(saved.companionDobs)).not.toContain('Synthetic');
});

it('skips terminal, unidentified, wrong-date, conflicting and overfull profiles',async()=>{
 const [a,b,c]=companions;
 expect(await collectCompanionDobs(today,[lead,a,{...b,guestID:null},{...c,checkIn:'2026-10-04'}],[lead],[JSON.stringify([reservationID,'g:first'])])).toEqual([]);
 expect(await collectCompanionDobs(today,[...profiles,{...a,reservationID:'other'}],[lead],[])).toHaveLength(2);
 expect(await collectCompanionDobs(today,[...profiles,dobGuest('d',null,{reservationID}),dobGuest('e',null,{reservationID})],[lead],[])).toEqual([]);
 expect(read).toHaveBeenCalledTimes(2);
});

it('honors explicit removal and never uses an unrelated or previous-day DOB',async()=>{
 const a=companions[0],rows=[lead,a],snap=dobSnapshot([lead],{complete:false});
 const prior=await collectCompanionDobs(today,rows,[lead],[]);
 read.mockResolvedValueOnce(Response.json({data:{guestID:a.guestID,birthDate:null}}));
 snap.companionDobs=await collectCompanionDobs(today,rows,[lead],[],prior);
 expect(dobDay(date,new Set([reservationID]),snap)).toMatchObject({captured:1,missing:1});
 expect(projectCurrentDobCoverage(today,snap,rows,at).coverage.dobKnown).toBe(1);
 read.mockResolvedValueOnce(Response.json({data:{guestID:'wrong',birthDate:'1999-03-03'}})).mockResolvedValueOnce(Response.json({data:{}}));
 snap.companionDobs=await collectCompanionDobs(today,rows,[lead],[],prior.map(p=>({...p,date:'2026-10-02'})));
 expect(dobDay(date,new Set([reservationID]),snap)).toMatchObject({captured:1,unknown:1});
});
