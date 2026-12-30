import {afterAll,afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import * as Store from '@/server/house-store';
import * as Db from '@/server/house-db';
import {changeWorldBar,readWorldBar,worldBarActivity,worldBarProperty} from '@/server/world-at-bar';
import {parseWorldBarCommand,prepareWorldBar,projectWorldBar,WORLD_BAR_COUNTRIES,worldBarAuthority,worldBarParts,worldBarWindow,type WorldBarActor,type WorldBarCommand} from '@/domain/world-at-bar';
import {rolePermissions,type Position} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
import {GET,POST} from '@/app/api/bar/world-at-bar/route';
import {GET as activityGET} from '@/app/api/bar/world-at-bar/activity/route';
import {GET as historyGET} from '@/app/api/bar/world-at-bar/history/route';
import {worldBarSameOrigin} from '@/server/world-at-bar-access';
const fixture=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>fixture.token?{value:fixture.token}:undefined})}));
const Game=await import(new URL('../public/world-at-the-bar-game.mjs',import.meta.url).href);
const property='8335835769864192',actorA={id:randomUUID(),name:'Synthetic recorder A'},actorB={id:randomUUID(),name:'Synthetic recorder B'};
const command=(actor:WorldBarActor,action:WorldBarCommand['action'],gameId:string|null,extra:Partial<WorldBarCommand>={}):WorldBarCommand=>({requestId:randomUUID(),expectedActorId:actor.id,action,gameId,...extra});
let oldEnv:NodeJS.ProcessEnv,users:Awaited<ReturnType<typeof Db.createUser>>[],tokens:string[];
beforeAll(async()=>{
 oldEnv={...process.env};for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])delete process.env[key];
 process.env.HOUSEOS_DB_PATH=path.join(mkdtempSync(path.join(os.tmpdir(),'houseos-worldbar-test-')),'synthetic.sqlite');
 users=[Db.createUser('Synthetic volunteer','Volunteer','1234','61'),Db.createUser('Synthetic manager','Bar Manager','2345','62'),Db.createUser('Synthetic cleaning','Cleaning','3456','63')];tokens=[];
 for(let i=0;i<users.length;i++){Db.authenticateUser(users[i].userCode,['1234','2345','3456'][i]);tokens.push(Db.createSession(users[i].id).token);}
});
afterEach(()=>{vi.restoreAllMocks();fixture.token='';});
afterAll(()=>{for(const [key,value] of Object.entries(oldEnv)){if(value!==undefined)process.env[key]=value;}for(const key of Object.keys(process.env))if(!(key in oldEnv))delete process.env[key];const g=globalThis as typeof globalThis&{__houseOsDb?:{close():void};__houseOsBindingDb?:{close():void}};g.__houseOsDb?.close();g.__houseOsBindingDb?.close();delete g.__houseOsDb;delete g.__houseOsBindingDb;});
describe('shared World at the Bar governed persistence',()=>{
 it('uses the exact existing country directory and rejects generic shared writes',()=>{expect([...WORLD_BAR_COUNTRIES].sort()).toEqual(Game.DIRECTORY.map((r:{code:string})=>r.code).sort());expect(isAllowedSharedScope('world-at-bar:'+property)).toBe(false);});
 it.each(['Volunteer','Bar','Bar Manager','General Manager','Operations Manager','Owner'] as Position[])('%s keeps existing participation authority',role=>expect(worldBarAuthority({id:'test',label:'test',mode:'ROLE',permissions:expandPermissionCompatibility(rolePermissions[role]),properties:[property]},property).play).toBe(true));
 it.each(['Volunteer','Bar','Cleaning'] as Position[])('%s cannot read operator reporting',role=>expect(worldBarAuthority({id:'test',label:'test',mode:'ROLE',permissions:expandPermissionCompatibility(rolePermissions[role]),properties:[property]},property).report).toBe(false));
 it.each(['Bar Manager','General Manager','Operations Manager','Owner'] as Position[])('%s uses existing management permissions',role=>expect(worldBarAuthority({id:'test',label:'test',mode:'ROLE',permissions:expandPermissionCompatibility(rolePermissions[role]),properties:[property]},property).report).toBe(true));
 it('requires property authority even with all permissions',()=>expect(worldBarAuthority({id:'test',label:'test',mode:'USER',permissions:'ALL',properties:['another']},property)).toEqual({play:false,report:false}));
 it('rejects operator names, timestamps, counters and invalid country submissions',()=>{for(const extra of [{operatorName:'Someone else'},{at:'2000-01-01'},{total:50},{country:'ZZ'}])expect(()=>parseWorldBarCommand({...command(actorA,'ADD',randomUUID(),{country:'MX'}),...extra})).toThrow();});
 it('records actual CDMX midnight and keeps the same game through date/month boundaries',()=>{
  const open=prepareWorldBar(null,command(actorA,'OPEN',null),actorA,'2026-10-31T23:59:00Z',randomUUID(),'h',1).state;
  const first=prepareWorldBar(open,command(actorA,'ADD',open.game.id,{country:'MX'}),actorA,'2026-11-01T05:59:59.000Z',randomUUID(),'h',2).state;
  const next=prepareWorldBar(first,command(actorB,'ADD',first.game.id,{country:'GB'}),actorB,'2026-11-01T06:00:01.000Z',randomUUID(),'h',3).state;
  expect(projectWorldBar(first,2,actorA,'2026-11-01T05:59:59Z').summary).toMatchObject({date:'2026-10-31',today:1,monthTotal:1});
  expect(projectWorldBar(next,3,actorA,'2026-11-01T06:00:02Z')).toMatchObject({game:{id:first.game.id,counts:{MX:1,GB:1}},summary:{date:'2026-11-01',today:1,todayLeaders:{countries:['GB'],count:1},monthTotal:1}});
 });
 it('uses actual Mexico City overnight intervals rather than UTC/calendar-day guessing',()=>{expect(worldBarWindow('2026-10-23','18:00','07:00')).toMatchObject({from:'2026-10-24T00:00:00.000Z',to:'2026-10-24T13:00:00.000Z',endDate:'2026-10-24'});expect(worldBarParts('2026-10-24T05:59:59Z').date).toBe('2026-10-23');expect(worldBarParts('2026-10-24T06:00:00Z').date).toBe('2026-10-24');expect(()=>worldBarWindow('2026-02-31')).toThrow();expect(()=>worldBarWindow('2026-10-23','24:00')).toThrow();});
 it('persists one canonical opening and attributes distinct accounts server-side',async()=>{
  const open=await changeWorldBar(property,command(actorA,'OPEN',null),async()=>actorA);
  const add=command(actorA,'ADD',open.game!.id,{country:'MX'}),saved=await changeWorldBar(property,add,async()=>actorA),replay=await changeWorldBar(property,add,async()=>actorA);
  expect(saved.game?.counts).toEqual({MX:1});expect(replay.replayed).toBe(true);expect(replay.receipt.id).toBe(saved.receipt.id);
  const receipt=(await Store.readWorldBarEventRows(property,{id:saved.receipt.id,limit:1}))[0];expect(receipt.payload_json).toMatchObject({actorUserId:actorA.id,actorName:actorA.name,country:'MX',action:'ADD'});expect(Number.isFinite(Date.parse(receipt.occurred_at))).toBe(true);
  expect(JSON.stringify(await readWorldBar(property,actorB))).not.toContain(actorA.name);expect((await readWorldBar(property,actorB)).game?.counts).toEqual({MX:1});
  await expect(changeWorldBar(property,{...add,country:'GB'},async()=>actorA)).rejects.toThrow('different command');
 });
 it('serializes concurrent devices and concurrent retries without lost or duplicate entries',async()=>{
  let view=await readWorldBar(property,actorA);const cmds=[command(actorA,'ADD',view.game!.id,{country:'US'}),command(actorB,'ADD',view.game!.id,{country:'GB'})];
  await Promise.all([changeWorldBar(property,cmds[0],async()=>actorA),changeWorldBar(property,cmds[1],async()=>actorB)]);
  await Promise.all([changeWorldBar(property,cmds[1],async()=>actorB),changeWorldBar(property,cmds[1],async()=>actorB)]);
  view=await readWorldBar(property,actorA);expect(view.game?.counts).toEqual({MX:1,US:1,GB:1});
 });
 it('undo targets only the same account entry, preserves audit, and cannot undo twice',async()=>{
  const view=await readWorldBar(property,actorA),target=view.undoEntryId!;
  await expect(changeWorldBar(property,command(actorB,'UNDO',view.game!.id,{entryId:target}),async()=>actorB)).rejects.toThrow('only your own');
  const undo=command(actorA,'UNDO',view.game!.id,{entryId:target});await changeWorldBar(property,undo,async()=>actorA);await changeWorldBar(property,undo,async()=>actorA);
  expect((await readWorldBar(property,actorB)).game?.counts).toEqual({MX:1,GB:1});expect((await readWorldBar(property,actorB)).summary.todayLeaders).toEqual({count:1,countries:['GB','MX']});await expect(changeWorldBar(property,command(actorA,'UNDO',view.game!.id,{entryId:target}),async()=>actorA)).rejects.toThrow('already reversed');
 });
 it('New Game preserves dated/history facts and refuses an obsolete device game',async()=>{
  const before=await readWorldBar(property,actorA),newGame=command(actorA,'NEW_GAME',before.game!.id),after=await changeWorldBar(property,newGame,async()=>actorA);
  expect(after.game?.counts).toEqual({});expect(after.summary.today).toBe(before.summary.today);expect(after.summary.todayLeaders).toEqual(before.summary.todayLeaders);expect(after.archivedGames).toBe(1);
  await expect(changeWorldBar(property,command(actorB,'ADD',before.game!.id,{country:'FR'}),async()=>actorB)).rejects.toThrow('Another device');
  const report=await worldBarActivity(property,worldBarWindow(worldBarParts(new Date().toISOString()).date));expect(report).toMatchObject({total:2,recorded:3,reversed:1,contributingOperators:2});expect(report.countries).toEqual({MX:1,GB:1});expect(report.operators.find(o=>o.id===actorA.id)).toMatchObject({recorded:2,drinks:1});
 });
 it('rolls back a failed mandatory audit rather than saving only counters',async()=>{
  const before=await readWorldBar(property,actorA),db=(globalThis as any).__houseOsDb;
  db.exec("CREATE TRIGGER synthetic_fail_game_audit BEFORE INSERT ON houseos_operational_events WHEN NEW.event_type='WORLD_BAR_ADD' BEGIN SELECT RAISE(ABORT,'synthetic audit unavailable'); END");
  try{await expect(changeWorldBar(property,command(actorA,'ADD',before.game!.id,{country:'FR'}),async()=>actorA)).rejects.toThrow('synthetic audit');expect(await readWorldBar(property,actorA)).toMatchObject({revision:before.revision,game:{counts:{}}});}finally{db.exec('DROP TRIGGER synthetic_fail_game_audit');}
 });
 it('does not reattribute a pending command after a login switch',async()=>{const view=await readWorldBar(property,actorA);await expect(changeWorldBar(property,command(actorA,'ADD',view.game!.id,{country:'MX'}),async()=>actorB)).rejects.toThrow('signed-in account changed');});
});
describe('real synthetic sessions and protected routes',()=>{
 const request=(body?:unknown,query='')=>new Request('https://isolated.invalid/api/bar/world-at-bar'+query,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:undefined);
 it('protects historical aggregates with existing game/property authority and exposes no operator reporting',async()=>{
  expect((await historyGET(request())).status).toBe(401);fixture.token=tokens[2];expect((await historyGET(request())).status).toBe(403);
  fixture.token=tokens[0];expect((await historyGET(request(undefined,'?propertyId=another'))).status).toBe(403);
  const response=await historyGET(request()),body=await response.json();expect(response.status).toBe(200);expect(body.history.basis).toBe('CONFIRMED_MANUAL_ADD_MINUS_UNDO');expect(response.headers.get('cache-control')).toBe('private, no-store');for(const secret of [actorA.name,actorA.id,'actorUserId','actorName','payload_json','operators'])expect(JSON.stringify(body)).not.toContain(secret);
  fixture.token=tokens[1];expect((await historyGET(request())).status).toBe(200);expect((await activityGET(new Request('https://isolated.invalid/api/bar/world-at-bar/activity?date=2026-10-24'))).status).toBe(200);
 });
 it('denies signed-out and unauthorized accounts and cross-property requests',async()=>{expect((await GET(request())).status).toBe(401);fixture.token=tokens[2];expect((await GET(request())).status).toBe(403);fixture.token=tokens[0];expect((await GET(request(undefined,'?propertyId=another'))).status).toBe(403);});
 it('permits normal participation, denies operator reporting to Volunteer, and allows manager reporting',async()=>{fixture.token=tokens[0];expect((await GET(request())).status).toBe(200);expect((await activityGET(new Request('https://isolated.invalid/api/bar/world-at-bar/activity?date=2026-10-24'))).status).toBe(403);fixture.token=tokens[1];expect((await activityGET(new Request('https://isolated.invalid/api/bar/world-at-bar/activity?date=2026-10-24'))).status).toBe(200);});
 it('denies a revoked session on fresh reads and writes',async()=>{const token=tokens[0];Db.destroySession(token);fixture.token=token;expect((await GET(request())).status).toBe(401);expect((await POST(request(command(actorA,'OPEN',null)))).status).toBe(401);});
 it('fails closed on database unavailability rather than reporting a successful save',async()=>{fixture.token=tokens[1];const actor={id:users[1].id,name:users[1].displayName};const view=await readWorldBar(property,actor);vi.spyOn(Store,'commitWorldBarDocument').mockRejectedValue(new Error('synthetic unavailable'));const response=await POST(request(command(actor,'ADD',view.game!.id,{country:'MX'})));expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false});});
 it('rejects a cross-origin action without a write',async()=>{const req=new Request('https://isolated.invalid/api/bar/world-at-bar',{method:'POST',headers:{origin:'https://other.invalid'},body:'{}'});expect((await POST(req)).status).toBe(403);});
 it('validates the served origin rather than Next internal host/protocol',()=>{expect(worldBarSameOrigin(new Request('http://localhost:3257/api/bar/world-at-bar',{headers:{host:'127.0.0.1:3257',origin:'http://127.0.0.1:3257'}}))).toBe(true);expect(worldBarSameOrigin(new Request('http://internal/api/bar/world-at-bar',{headers:{host:'houseosmx.vercel.app',origin:'https://houseosmx.vercel.app','x-forwarded-proto':'https'}}))).toBe(true);expect(worldBarSameOrigin(new Request('http://internal/api/bar/world-at-bar',{headers:{host:'houseosmx.vercel.app',origin:'https://other.invalid','x-forwarded-proto':'https'}}))).toBe(false);});
});

describe('closing extensions use the existing atomic game boundary',()=>{
 const extension=async(actor:WorldBarActor)=>{const v=await readWorldBar(property,actor);return command(actor,'EXTEND_CLOSING',v.game!.id,{closingDate:v.closing.date,expectedClosingAt:v.closing.deadline})};
 it('recovers a committed extension after a lost response exactly once and another authorized reader finds it',async()=>{
  const before=await readWorldBar(property,actorA),intent=await extension(actorA),commit=Store.commitWorldBarDocument;
  const spy=vi.spyOn(Store,'commitWorldBarDocument').mockImplementationOnce(async(...args)=>{await commit(...args);throw Error('Synthetic lost extension response')});
  await expect(changeWorldBar(property,intent,async()=>actorA)).rejects.toThrow('lost extension');
  const saved=await readWorldBar(property,actorB),retry=await changeWorldBar(property,intent,async()=>actorA);
  expect(saved.closing.deadline).not.toBe(before.closing.deadline);expect(retry).toMatchObject({replayed:true,closing:saved.closing});expect(spy).toHaveBeenCalledTimes(1);expect(saved.game).toEqual(before.game);expect(saved.summary).toEqual(before.summary);
 });
 it('rejects a second stale extension instead of silently adding or duplicating minutes',async()=>{const a=await extension(actorA),b=await extension(actorB),saved=await changeWorldBar(property,a,async()=>actorA);await expect(changeWorldBar(property,b,async()=>actorB)).rejects.toThrow('closing time changed');expect((await readWorldBar(property,actorB)).closing).toEqual(saved.closing)});
 it('rolls back the deadline when mandatory audit persistence fails',async()=>{
  const before=await readWorldBar(property,actorA),intent=await extension(actorA),db=(globalThis as any).__houseOsDb;
  db.exec("CREATE TRIGGER synthetic_fail_closing_audit BEFORE INSERT ON houseos_operational_events WHEN NEW.event_type='WORLD_BAR_EXTEND_CLOSING' BEGIN SELECT RAISE(ABORT,'synthetic closing audit unavailable'); END");
  try{await expect(changeWorldBar(property,intent,async()=>actorA)).rejects.toThrow('closing audit');expect(await readWorldBar(property,actorB)).toMatchObject({revision:before.revision,closing:before.closing,game:before.game});}finally{db.exec('DROP TRIGGER synthetic_fail_closing_audit')}
 });
 it('preserves a concurrent drink on CAS retry without duplicating its own extension',async()=>{const before=await readWorldBar(property,actorA),intent=await extension(actorA),commit=Store.commitWorldBarDocument;vi.spyOn(Store,'commitWorldBarDocument').mockImplementationOnce(async(...args)=>{await changeWorldBar(property,command(actorB,'ADD',before.game!.id,{country:'MX'}),async()=>actorB);return commit(...args)});const saved=await changeWorldBar(property,intent,async()=>actorA);expect(saved.game?.counts.MX).toBe((before.game?.counts.MX||0)+1);expect(saved.closing.deadline).toBe(new Date(Date.parse(before.closing.deadline)+300000).toISOString());});
 it('uses the exact existing signed-in role/property gate and returns the same saved deadline to another permitted session',async()=>{
  const req=(body:unknown)=>new Request('https://isolated.invalid/api/bar/world-at-bar',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const actor={id:users[1].id,name:users[1].displayName},intent=await extension(actor);fixture.token=tokens[2];expect((await POST(req(intent))).status).toBe(403);fixture.token=tokens[1];const response=await POST(req(intent)),saved=await response.json();expect(response.status).toBe(200);expect(saved.receipt.action).toBe('EXTEND_CLOSING');
  fixture.token=Db.createSession(users[0].id).token;const fresh=await GET(new Request('https://isolated.invalid/api/bar/world-at-bar'));expect(fresh.status).toBe(200);expect((await fresh.json()).closing).toEqual(saved.closing);
 });
});
