import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const auth=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:auth.token})})}));
let directory:string;
beforeEach(()=>{
 vi.resetModules();
 directory=mkdtempSync(join(tmpdir(),'clock-acceptance-'));
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','HOUSEOS_REQUIRE_MANAGED_DB','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_DB_PATH',join(directory,'clock.sqlite'));
 vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Only local storage allowed');}));
});
afterEach(()=>{
 const state=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};
 state.__houseOsDb?.close();delete state.__houseOsDb;
 vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();
 rmSync(directory,{recursive:true,force:true});
});
const request=(data:object)=>new Request('https://hotel.example/api/time-clock',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
const input=(code:string)=>({code,mode:'punch',requestId:crypto.randomUUID()});

it('reserves codes atomically, issues no staff login, and restricts a real device session to the keypad',async()=>{
 const store=await import('@/server/house-store');
 const admin=await import('@/app/api/time-clock/admin/route');
 const clock=await import('@/app/api/time-clock/route');
 const report=await import('@/app/api/time-clock/week/route');
 const owner=await store.createUser('Manager','Owner','9876','01');
 const managerSession=(await store.createSession(owner.id)).token;
 auth.token=managerSession;
 vi.useFakeTimers({toFake:['Date']});
 vi.setSystemTime(new Date('2026-12-28T07:55:00-06:00'));
 const staff={id:'a',active:true,name:'Synthetic staff',staffType:'STAFF'};
 const shift={id:'morning',personId:'a',start:'08:00',end:'16:00',date:'2026-12-28',status:'PUBLISHED'};
 expect((await store.saveSharedDocument('tools',{people:[staff],scheduleAssignments:[shift]},0,'SYSTEM')).ok).toBe(true);
 const [first,retry,device]=await Promise.all([store.reserveClockCode('a'),store.reserveClockCode('a'),store.reserveClockCode()]);
 expect(first.id).toBe(retry.id);
 expect(device.userCode).not.toBe(first.userCode);
 expect([device.userCode,first.userCode]).not.toContain(await store.nextUserCode());
 expect(await store.listAllUsers()).toHaveLength(1);
 expect(await store.authenticateUser(first.userCode,'1234')).toBeNull();
 await expect(store.createUser('Another login','Bar','7733',first.userCode)).rejects.toThrow();
 expect((await clock.POST(request(input(first.userCode)))).status).toBe(403);
 expect((await admin.POST(request({action:'pin',pin:'8374'}))).status).toBe(200);
 const login=await store.authenticateUser(device.userCode,'8374');
 expect(login?.role).toBe('Time Clock');
 const kiosk=(await store.createSession(device.id,login!)).token;
 auth.token=kiosk;
 expect(await store.sessionUser(kiosk)).toBeNull();
 expect((await store.sessionUser(kiosk,true))?.id).toBe(device.id);
 expect((await admin.GET()).status).toBe(403);
 expect((await admin.POST(request({action:'pin',pin:'2222'}))).status).toBe(403);
 const week=new Request('https://hotel.example/api/time-clock/week');
 expect((await report.GET(week)).status).toBe(403);
 vi.setSystemTime(new Date('2026-12-28T08:01:00-06:00'));
 const arrival=input(first.userCode);
 for(const extra of [{at:'07:59'},{mode:'out'},{requestId:'bad'},{direction:'claim'},{personId:'a'}]){
  expect((await clock.POST(request({...arrival,...extra}))).status).toBe(400);
 }
 const saved=await Promise.all([clock.POST(request(arrival)),clock.POST(request(input(first.userCode)))]);
 const receipts=await Promise.all(saved.map(r=>r.json()));
 expect(receipts.map(r=>r.duplicate).sort()).toEqual([false,true]);
 expect(receipts.every(r=>r.action==='in'&&r.arrival==='08:01'&&r.end==='16:00'&&!r.name&&!r.code&&!r.personId)).toBe(true);
 vi.setSystemTime(new Date('2026-12-28T09:22:00-06:00'));
 const oldClient=await clock.POST(request({code:first.userCode}));
 expect(oldClient.status).toBe(409);
 expect((await oldClient.json()).error).toContain('Refresh this page');
 auth.token=managerSession;
 vi.setSystemTime(new Date('2026-12-28T16:00:00-06:00'));
 const value=await (await report.GET(week)).json();
 expect(value.rows).toHaveLength(1);
 expect(value.rows[0]).toMatchObject({status:'Late',late:1,outStatus:'Missing'});
 expect(value.rows[0].autoOut).toBeUndefined();
 auth.token=kiosk;
 vi.setSystemTime(new Date('2026-12-28T16:14:00-06:00'));
 const departure=input(first.userCode);
 const out=await Promise.all([clock.POST(request(departure)),clock.POST(request(departure))]);
 const confirmations=await Promise.all(out.map(r=>r.json()));
 expect(confirmations.map(r=>r.duplicate).sort()).toEqual([false,true]);
 expect(confirmations.every(r=>r.action==='out'&&r.departure==='16:14'&&r.arrival==='08:01'&&!r.name&&!r.requestId)).toBe(true);
 vi.setSystemTime(new Date('2026-12-28T16:40:00-06:00'));
 expect(await (await clock.POST(request(departure))).json()).toMatchObject({action:'out',duplicate:true,departure:'16:14'});
 auth.token=managerSession;
 const after=await (await report.GET(week)).json();
 expect(after.rows).toHaveLength(1);
 expect(after.rows[0]).toMatchObject({status:'Late',late:1,end:'16:00',outStatus:'Recorded',departure:'16:14',departureDay:shift.date});
 expect(after.rows[0].autoOut).toBeUndefined();
 expect((await admin.POST(request({action:'pin',pin:'8349'}))).status).toBe(200);
 expect(await store.sessionUser(kiosk,true)).toBeNull();
},15000);

it('resolves the ambiguous Monday morning code once and keeps both punches in the correct start weeks',async()=>{
 const store=await import('@/server/house-store');
 const {POST}=await import('@/app/api/time-clock/route');
 const {configScope,report}=await import('@/server/time-clock');
 vi.useFakeTimers({toFake:['Date']});
 const at=(stamp:string)=>vi.setSystemTime(new Date(stamp+':00-06:00'));
 at('2026-12-27T20:00');
 const people=['a','b'].map(id=>({id,active:true,name:'Synthetic '+id,staffType:'STAFF'}));
 const shifts=people.flatMap(({id:personId})=>[
  {id:personId+'-night',personId,status:'PUBLISHED',date:'2026-12-27',start:'20:00',end:'05:00'},
  {id:personId+'-day',personId,status:'PUBLISHED',date:'2026-12-28',start:'06:00',end:'08:00'}
 ]);
 await store.saveSharedDocument('tools',{people,scheduleAssignments:shifts},0,'SYSTEM');
 await store.saveSharedDocument(configScope,{enabledAt:new Date().toISOString()},0,'SYSTEM');
 const device=await store.reserveClockCode();
 await store.resetUserPin(device.id,'3947');
 await store.updateUserProfile(device.id,{active:true});
 const login=await store.authenticateUser(device.userCode,'3947');
 auth.token=(await store.createSession(device.id,login!)).token;
 const codes=await Promise.all(people.map(async p=>(await store.reserveClockCode(p.id)).userCode));
 for(const code of codes)expect((await POST(request(input(code)))).status).toBe(200);
 at('2026-12-28T05:20');
 const period={from:'2026-12-27',to:'2026-12-28'};
 for(const [i,direction] of ['out','in'].entries()){
  const punch=input(codes[i]);
  const choice=await POST(request(punch));
  expect(choice.status).toBe(409);
  expect(await choice.json()).toMatchObject({choice:{inStart:'06:00',outEnd:'05:00'}});
  const req={...punch,direction};
  const receipt=await (await POST(request(req))).json();
  expect(receipt).toMatchObject({action:direction,duplicate:false});
  expect(await (await POST(request(req))).json()).toEqual({...receipt,duplicate:true});
  if(direction==='out')expect(receipt).toMatchObject({departure:'05:20',departureDay:period.to});
 }
 const data=await report(period);
 expect(data.rows).toHaveLength(4);
 expect(data.rows[0]).toMatchObject({day:period.from,outStatus:'Recorded',departureDay:period.to,departure:'05:20'});
 expect(data.rows[1]).toMatchObject({day:period.from,outStatus:'Missing'});
 expect(data.rows[2]).toMatchObject({day:period.to,status:'Upcoming'});
 expect(data.rows[3]).toMatchObject({day:period.to,arrival:'05:20',outStatus:'Open'});

 // Staff B can leave at 08:00 and intentionally start the adjacent shift before 08:01.
 const adjacent={id:'b-next',personId:'b',status:'PUBLISHED',date:period.to,start:'08:00',end:'14:00'};
 await store.saveSharedDocument('tools',{people,scheduleAssignments:[...shifts,adjacent]},1,'SYSTEM');
 at('2026-12-28T08:00');
 const end={...input(codes[1]),direction:'out'};
 expect(await (await POST(request(end))).json()).toMatchObject({action:'out',departure:'08:00',duplicate:false});
 const next=input(codes[1]);
 const check=await POST(request(next));
 expect(check.status).toBe(409);
 expect(await check.json()).toMatchObject({choice:{inStart:'08:00',outEnd:'08:00',alreadyOut:'08:00'}});
 expect((await report(period)).rows[4].arrival).toBeUndefined();
 const confirm={...next,direction:'in'};
 expect(await (await POST(request(confirm))).json()).toMatchObject({action:'in',arrival:'08:00',duplicate:false});
 expect(await (await POST(request(confirm))).json()).toMatchObject({action:'in',duplicate:true});
 expect(await (await POST(request(end))).json()).toMatchObject({action:'out',duplicate:true});
 const result=await report(period);
 expect(result.rows).toHaveLength(5);
 expect(result.rows[4]).toMatchObject({arrival:'08:00',outStatus:'Open',late:0});
},15000);

it('loads consecutive weeks once, includes archived punches by shift date and restricts range access',async()=>{
 const store=await import('@/server/house-store');
 const {GET}=await import('@/app/api/time-clock/week/route');
 const {clockShifts,newPunch}=await import('@/domain/time-clock');
 const {configScope}=await import('@/server/time-clock');
 const owner=await store.createUser('Manager','Owner','9876','01');
 const employee=await store.createUser('Desk','Reception','9875','02');
 const read=(query:string)=>GET(new Request('https://hotel.example/api/time-clock/week?'+query));
 const range='from=2026-12-27&to=2026-12-28';
 auth.token=(await store.createSession(employee.id)).token;
 expect((await read(range)).status).toBe(403);
 auth.token=(await store.createSession(owner.id)).token;
 for(const q of ['from=2026-12-28','to=2026-12-28','from=2026-12-30&to=2026-12-28',range+'&week=2026-12-21','week=2026-12-27','from=2026-01-01&to=2027-01-02']){
  expect((await read(q)).status).toBe(400);
 }
 const staff={id:'a',active:true,name:'Synthetic staff',staffType:'STAFF'};
 const shifts=['2026-12-26','2026-12-27','2026-12-28','2026-12-29'].map((date,i)=>({
  id:date,date,personId:'a',status:'PUBLISHED',start:i===1?'20:00':'08:00',end:i===1?'05:00':'16:00'
 })) as import('@/domain/tools').ScheduleAssignment[];
 const planned=clockShifts(shifts,[{...staff,kind:'Clock only',code:'05'}]);
 const punches=planned.map((s,i)=>newPunch(s,'kiosk',new Date((i===1?'2026-12-28T00:01':s.day+'T08:00')+':00-06:00'),String(i)));
 // The Sunday shift is now off the roster. A saved arrival must still appear.
 await store.saveSharedDocument('tools',{people:[staff],scheduleAssignments:shifts.filter((_,i)=>i!==1)},0,'SYSTEM');
 const prefix=configScope.replace('config','week')+':';
 await store.saveSharedDocument(prefix+'2026-12-21',{punches:punches.slice(0,2)},0,'SYSTEM');
 await store.saveSharedDocument(prefix+'2026-12-28',{punches:punches.slice(2)},0,'SYSTEM');
 const result=await (await read(range)).json();
 expect(result.rows).toEqual([
  expect.objectContaining({day:'2026-12-27',arrivalDay:'2026-12-28',overnight:true,status:'Late'}),
  expect.objectContaining({day:'2026-12-28',status:'On time'})
 ]);
 const one=await (await read('from=2026-12-28&to=2026-12-28')).json();
 expect(one.rows).toEqual([result.rows[1]]);
 const week=await (await read('week=2026-12-28')).json();
 expect(week).toMatchObject({week:'2026-12-28',last:'2027-01-03'});
 expect(week.rows).toHaveLength(2);
 await store.saveSharedDocument(prefix+'2027-01-04',{punches:null},0,'SYSTEM');
 expect((await read('from=2026-12-27&to=2027-01-04')).status).toBe(503);
});
