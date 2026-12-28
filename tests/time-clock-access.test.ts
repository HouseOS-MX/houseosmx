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
 expect((await clock.POST(request({code:first.userCode}))).status).toBe(403);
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
 expect((await clock.POST(request({code:first.userCode,at:'07:59'}))).status).toBe(400);
 const saved=await Promise.all([clock.POST(request({code:first.userCode})),clock.POST(request({code:first.userCode}))]);
 const receipts=await Promise.all(saved.map(r=>r.json()));
 expect(receipts.map(r=>r.duplicate).sort()).toEqual([false,true]);
 expect(receipts.every(r=>r.arrival==='08:01'&&r.end==='16:00'&&!r.name)).toBe(true);
 auth.token=managerSession;
 vi.setSystemTime(new Date('2026-12-28T16:00:00-06:00'));
 const value=await (await report.GET(week)).json();
 expect(value.rows).toHaveLength(1);
 expect(value.rows[0]).toMatchObject({status:'Late',late:1,autoOut:'16:00'});
 expect((await admin.POST(request({action:'pin',pin:'8349'}))).status).toBe(200);
 expect(await store.sessionUser(kiosk,true)).toBeNull();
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
 const punches=planned.map((s,i)=>newPunch(s,'kiosk',new Date((i===1?'2026-12-28T00:01':s.day+'T08:00')+':00-06:00')));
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
