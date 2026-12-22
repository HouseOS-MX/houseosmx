import {beforeAll,expect,it,vi} from 'vitest';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {GET,POST} from '@/app/api/operations/volunteers/route';
import {POST as convert} from '@/app/api/operations/volunteers/type/route';
import {defaultOptions,parseOptions,parseNote,stages,blankVolunteer,parseVolunteer,stayStatus,volunteerEditor,volunteerScope,volunteerUrl} from '@/domain/volunteers';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
import {createUser,createSession,getSharedDocumentRaw,sessionUser,listAllUsers,authenticateUser,type StoredUser} from '@/server/house-store';
import {saveSharedDocument} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
import {bindUserToPerson} from '@/server/person-model';
import {assignReturningUserCode} from '@/server/user-code-lifecycle';
import type {RosterPerson} from '@/domain/tools';
const f=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:f.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
const origin='https://local.invalid',url=origin+volunteerUrl;
const users:StoredUser[]=[];
const people:RosterPerson[]=[];
const login=async(i:number)=>f.token=(await createSession(users[i].id)).token;
const read=(query='')=>GET(new Request(url+query));
const input={...blankVolunteer(),name:'Example Volunteer',comments:'private comment',dob:'2001-02-02',nationality:'Denmark'};
async function write(profile=input,file?:Buffer,action?:string,extras:Record<string,unknown>={}){
 const data=new FormData();if(action)data.set('action',action);
 for(const [key,value] of Object.entries({requestId:randomUUID(),id:profile.id,version:profile.version,profile:JSON.stringify(profile)}))data.set(key,value);
 for(const [key,value] of Object.entries(extras))data.set(key,JSON.stringify(value));
 if(file)data.set('passport',new Blob([new Uint8Array(file)],{type:'image/png'}),'example.png');
 return POST(new Request(url,{method:'POST',headers:{origin},body:data}));
}
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',join(mkdtempSync(join(tmpdir(),'houseos-volunteers-')),'test.sqlite'));
 for(const [id,role] of [['person-mario','Owner'],['person-jules','Owner'],['person-deanna','General Manager'],['person-michael','General Manager'],['PERSON-1788384155981-sntr','General Manager'],['PERSON-1788384241857-203k','General Manager'],['PERSON-298fc5d6-6d29-459b-b7e6-bc7e44990db2','Operations Manager'],['other','General Manager'],['legacy','Volunteer']]){
  const user=await createUser('Test '+id,role,'2468',String(11+users.length));
  users.push(user);people.push({id,authUserId:user.id,active:true,userCode:user.userCode,name:user.displayName,primaryFunction:'Bar',functions:['Bar'],phone:''});
  await setUserAccessAssignment(user.id,{permissions:users.length===7?['HOUSE_OVERVIEW_VIEW']:users.length===9?'ROLE_DEFAULT':'ALL',properties:['8335835769864192']},'Fixture');
 }
 people.push({id:'inactive',active:false,staffType:'VOLUNTEER',name:'Inactive legacy',primaryFunction:'Bar',functions:['Bar'],phone:''});
 saveSharedDocument('tools',{people,scheduleAssignments:[{personId:'legacy',id:'history'}]},0,'Fixture');
});
it('limits private records to the seven exact active identities, with no role or general scope fallback',async()=>{
 for(let i=0;i<8;i++){await login(i);expect((await read('?access')).status).toBe(i===7?403:200)}
 expect(volunteerEditor([...people,{...people[0],id:'copy'}],users[0])).toBe(false);
 expect(isAllowedSharedScope(volunteerScope)).toBe(false);
 expect(isAllowedSharedScope(volunteerScope+':image:123')).toBe(false);
 expect((await write()).status).toBe(403);
});
it('uses calendar dates, checks invalid stays and keeps past profiles',()=>{
 const today='2026-12-22';
 expect(stayStatus({...input,departure:today},today)).toBe('Active');
 expect(stayStatus({...input,arrival:'2026-12-23'},today)).toBe('Upcoming');
 expect(stayStatus({...input,departure:'2026-12-21'},today)).toBe('Past');
 expect(()=>parseVolunteer({...input,arrival:today,departure:'2026-12-19'},today)).toThrow();
 expect(()=>parseVolunteer({...input,dob:'2020-02-31'},today)).toThrow();
});
it('saves private fields and passport separately, shares edits with Laura, rejects stale saves and extra logins',async()=>{
 await login(0);
 expect((await write(input,Buffer.from('bad'))).status).toBe(400);
 const saved=await write(input,await sharp({create:{width:24,height:16,channels:3,background:'orange'}}).png().toBuffer());
 expect(saved.status).toBe(200);
 const {volunteer}=await saved.json();
 const roster=(await getSharedDocumentRaw('tools'))!.state as {people:RosterPerson[]};
 expect(roster.people.at(-1)).toMatchObject({name:input.name,staffType:'VOLUNTEER',active:true});
 expect(JSON.stringify(roster)).not.toMatch(/private comment|2001-02-02|passport/);
 expect(roster.people.at(-1)?.authUserId).toBeUndefined();expect(await listAllUsers()).toHaveLength(9);
 await expect(bindUserToPerson('any',volunteer.id,'fixture')).rejects.toThrow(/profiles only/);
 await login(6);
 expect((await (await read()).json()).volunteers).toContainEqual(volunteer);
 const image='?image=passport&id='+volunteer.id;
 expect((await read(image)).headers.get('content-type')).toBe('image/webp');
 expect((await write({...volunteer,comments:'Changed'})).status).toBe(200);
 expect((await write(volunteer)).status).toBe(409);
 await login(7);expect((await read(image)).status).toBe(403);
});
it('an explicit People change turns off a linked account and keeps the existing shift and binding',async()=>{
 const token=await login(8);await login(0);
 const res=await convert(new Request(url+'/type',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({id:'legacy',authUserId:users[8].id,confirm:true})}));
 expect(res.status,await res.text()).toBe(200);
 expect(await sessionUser(token)).toBeNull();
 expect(await authenticateUser('19','2468')).toBeNull();
 expect((await listAllUsers()).find(u=>u.id===users[8].id)).toMatchObject({active:false,userCode:''});
 expect((await (await read()).json()).volunteers.some((v:{id:string})=>v.id==='legacy')).toBe(true);
 expect((await getSharedDocumentRaw('tools'))!.state).toMatchObject({scheduleAssignments:[{id:'history',personId:'legacy'}]});
 await expect(assignReturningUserCode(users[0],users[8].id)).rejects.toThrow(/profiles only/);
});

it('excludes inactive legacy profiles and retires only an enrolled person, preserving past and future shifts',async()=>{
 await login(0);
 const directory=async()=>(await (await read()).json()).volunteers as typeof input[];
 expect((await directory()).some(v=>v.id==='inactive')).toBe(false);
 expect((await write({...input,id:'inactive'})).status).toBe(409);
 const person=(await directory()).find(v=>v.id==='legacy')!;
 const before=(await getSharedDocumentRaw('tools'))!;
 const state=before.state as {scheduleAssignments:object[]};
 const shifts=[...state.scheduleAssignments,{id:'next',date:'2099-01-02',personId:person.id}];
 saveSharedDocument('tools',{...state,scheduleAssignments:shifts},before.revision,'Fixture');
 expect((await write({...person,active:false})).status).toBe(400);
 const saved=await write({...person,active:false},undefined,'retire');
 expect(saved.status).toBe(200);
 const past=(await directory()).find(v=>v.id===person.id)!;
 expect(past.active).toBe(false);expect(stayStatus(past,'2026-12-22')).toBe('Past');
 expect((await write({...past,active:true},undefined,'restore')).status).toBe(200);
 expect((await directory()).find(v=>v.id===person.id)?.active).toBe(true);
 expect((await getSharedDocumentRaw('tools'))!.state).toMatchObject({scheduleAssignments:shifts});
 expect((await listAllUsers()).find(u=>u.id===users[8].id)).toMatchObject({active:false,userCode:''});
});

it('adds reusable profile choices, keeps scheduling intact and refuses stale option edits',async()=>{
 await login(0);
 const updated={interests:[...defaultOptions.interests,'Art'],aptitudes:['Organized','Speaks in public'],suitability:['Bar','Kitchen']};
 const sample={...input,name:'Volunteer example two',interests:['Art'],aptitudes:['Organized'],suitability:['Bar','Kitchen']};
 const change={options:{base:defaultOptions,next:updated}};
 const res=await write(sample,undefined,undefined,change);
 expect(res.status).toBe(200);
 const {volunteer}=await res.json();
 expect(volunteer).toMatchObject({aptitudes:['Organized'],suitability:['Bar','Kitchen'],interests:['Art']});
 const roster=(await getSharedDocumentRaw('tools'))!.state as {people:RosterPerson[]};
 expect(roster.people.at(-1)).toMatchObject({primaryFunction:'Activities',functions:['Activities']});
 expect(JSON.stringify(roster)).not.toMatch(/Speaks in public|Organized|Kitchen|Art"/);
 await login(6);
 expect((await (await read()).json()).options).toEqual(updated);
 expect((await write(volunteer,undefined,undefined,change)).status).toBe(409);
 const next=await write({...volunteer,primaryFunction:'Bar',functions:['Bar']},undefined,undefined,{options:{base:updated,next:defaultOptions}});
 expect(next.status).toBe(200);
 const {volunteer:existing}=await next.json();
 expect(existing).toMatchObject({primaryFunction:'Activities',functions:['Activities'],interests:['Art']});
 expect((await write(existing)).status).toBe(200);
 expect((await write({...sample,name:'Another person'})).status).toBe(409);
});
it('keeps the dated log private, attributed and append-only through edits and dismissal',async()=>{
 await login(0);
 let person={...input,name:'Sample volunteer three'};
 for(const stage of stages){
  const before=person.discipline.length;
  const note={stage,notes:'Sensitive history '+stage,date:'2022-01-03',by:'wrong',at:'incorrect'};
  const res=await write({...person,discipline:[]},undefined,undefined,{note});
  expect(res.status).toBe(200);
  person=(await res.json()).volunteer;
  expect(person.active).toBe(true);
  expect(person.discipline).toHaveLength(before+1);
  expect(person.discipline.at(-1)).toMatchObject({by:users[0].displayName,date:note.date,notes:note.notes,stage});
  expect(person.discipline.at(-1)?.at).not.toBe('incorrect');
 }
 await login(6);
 const saved=await write({...person,discipline:[],comments:'Non-disciplinary edit'});
 expect((await saved.json()).volunteer.discipline).toEqual(person.discipline);
 const roster=await getSharedDocumentRaw('tools');
 expect(JSON.stringify(roster?.state)).not.toMatch(/Sensitive history|Dismissal|Non-disciplinary edit/);
 await login(7);expect((await read()).status).toBe(403);
 expect((await write(person,undefined,undefined,{note:{stage:'General note',notes:'No',date:'2022-01-01'}})).status).toBe(403);
});
it('validates countries, custom choices and dated notes',async()=>{
 await login(0);
 expect((await write({...input,name:'Country example',nationality:'Unknown example'})).status).toBe(400);
 expect(()=>parseOptions({...defaultOptions,aptitudes:['Arts',' arts ']})).toThrow();
 expect(()=>parseOptions({...defaultOptions,suitability:[' ']})).toThrow();
 for(const note of [{stage:'Unknown',date:'2024-01-01',notes:'test'},{stage:'Dismissal',date:'2025-02-29',notes:'test'},
  {stage:'Final warning',date:'2099-12-01',notes:'test'},{stage:'Written warning',date:'2024-01-01',notes:'  '}]){
  expect(()=>parseNote(note,'2026-12-22')).toThrow();
 }
});

it('allows beds 1–8 only and preserves an assignment when older clients omit the field',()=>{
 const day='2026-12-22';
 for(const bedNumber of ['','1','2','3','4','5','6','7','8']){
  expect(parseVolunteer({...input,bedNumber},day).bedNumber).toBe(bedNumber);
 }
 for(const bedNumber of ['0','9','02','1.5','2a',true,1,null,{}]){
  expect(()=>parseVolunteer({...input,bedNumber},day)).toThrow(/Choose bed/);
 }
 const legacy={...input,bedNumber:undefined};
 expect(parseVolunteer(legacy,day).bedNumber).toBe('');
 expect(parseVolunteer(legacy,day,defaultOptions,{bedNumber:'8'}).bedNumber).toBe('8');
});
it('saves, reassigns and clears a bed privately with all revisions retained',async()=>{
 await login(0);
 let person={...input,name:'Bed test',bedNumber:'1'};
 for(const bedNumber of ['1','8','']){
  const res=await write({...person,bedNumber});
  expect(res.status).toBe(200);
  person=(await res.json()).volunteer;
  await login(3);
  const list=(await (await read()).json()).volunteers;
  expect(list.find((v:typeof input)=>v.id===person.id)).toMatchObject({bedNumber,comments:input.comments});
 }
 const directory=await getSharedDocumentRaw(volunteerScope);
 const entries=(directory?.state as {entries:{id:string;fields:typeof input}[]}).entries;
 expect(entries.filter(e=>e.id===person.id).map(e=>e.fields.bedNumber)).toEqual(['1','8','']);
 expect(JSON.stringify((await getSharedDocumentRaw('tools'))?.state)).not.toContain('bedNumber');
});
