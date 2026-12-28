import {beforeAll,expect,it,vi} from 'vitest';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {GET,POST} from '@/app/api/operations/people/route';
import {employeeScope,peopleUrl,type DirectoryData,type Employee} from '@/domain/employees';
import {identifyViewer} from '@/server/employee-access';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
import {createUser,createSession,getSharedDocumentRaw,type StoredUser} from '@/server/house-store';
import {saveSharedDocument} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
import type {RosterPerson} from '@/domain/tools';

const f=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:f.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
const origin='https://local.invalid',url=origin+peopleUrl;
const users:StoredUser[]=[],people:RosterPerson[]=[];
const login=async(i:number)=>f.token=(await createSession(users[i].id)).token;
const read=(query='')=>GET(new Request(url+query));
const list=async():Promise<DirectoryData>=>{const r=await read();expect(r.status).toBe(200);return r.json()};
const person=async(id='direct')=>(await list()).people.find(p=>p.id===id)!;
const manager='PERSON-af68e29b-c1a7-4ff8-89cc-5e89654a43ae';
const note={stage:'Written warning',date:'2020-02-01',notes:'Confidential entry'};
async function write(profile:Employee,extras:{note?:typeof note;action?:string;file?:Buffer;origin?:string;attachments?:File[];entryId?:string}={}){
 const form=new FormData();
 for(const [key,value] of Object.entries({requestId:randomUUID(),id:profile.id,version:profile.version,profile:JSON.stringify(profile)}))form.set(key,value);
 for(const file of extras.attachments??[])form.append('evidence',file);
 if(extras.entryId)form.set('entryId',extras.entryId);
 if(extras.action)form.set('action',extras.action);
 if(extras.note)form.set('note',JSON.stringify(extras.note));
 if(extras.file)form.set('passport',new Blob([new Uint8Array(extras.file)],{type:'image/png'}),'example.png');
 return POST(new Request(url,{method:'POST',headers:{origin:extras.origin||origin},body:form}));
}
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',join(mkdtempSync(join(tmpdir(),'employees-')),'test.sqlite'));
 for(const [id,role] of [['person-mario','Owner'],['person-jules','Owner'],['person-deanna','General Manager'],['PERSON-1788384155981-sntr','General Manager'],['person-michael','General Manager'],['PERSON-1788384241857-203k','General Manager'],[manager,'Front Desk Lead'],['PERSON-298fc5d6-6d29-459b-b7e6-bc7e44990db2','Operations Manager'],['other','General Manager'],['otherlead','Front Desk Lead']]){
  const user=await createUser('Test '+id,role,'2468',String(11+users.length));
  users.push(user);people.push({id,authUserId:user.id,active:true,userCode:user.userCode,name:user.displayName,primaryFunction:'Management',functions:['Management'],phone:''});
  await setUserAccessAssignment(user.id,{permissions:users.length===7?['HOUSE_MANAGER_DAILY']:'ALL',properties:['8335835769864192']},'Fixture');
 }
 for(const id of ['direct','separate','volunteer'])people.push({id,name:'Sample '+id,primaryFunction:'Bar',functions:['Bar'],staffType:id==='volunteer'?'VOLUNTEER':'STAFF',active:true,phone:''});
 saveSharedDocument('tools',{people,scheduleAssignments:[{personId:'direct',id:'history'}],
  trainingPrograms:[{id:'one',title:'Bar',version:2,status:'PUBLISHED',modules:[{id:'a',title:'Opening'}]},{id:'draft',title:'Draft',status:'DRAFT',modules:[{id:'a',title:'Draft module'}]}],
  trainingProgress:[{id:'cert',personId:'direct',programId:'one',moduleId:'a',status:'CERTIFIED',completedAt:'2025-01-02T03:00:00Z',verifiedBy:'Examiner'},
  {id:'pending',personId:'separate',programId:'one',moduleId:'a',status:'NOT_STARTED',dueDate:'2027-01-01'}]},0,'Fixture');
});
it('grants the four full identities only, limits OPS and excludes Volunteers',async()=>{
 for(let i=0;i<6;i++){
  await login(i);const data=await list();
  expect(data.level).toBe(i<4?'Leadership':'OPS');
  expect(data.canSetReportsTo).toBe(i<4||i===4);
  expect(data.people.filter(p=>['Leadership','OPS'].includes(p.level))).toHaveLength(i<4?6:0);
  expect(data.people.some(p=>p.id===manager)).toBe(true);
  expect(data.people.some(p=>p.id==='volunteer')).toBe(false);
 }
 expect(isAllowedSharedScope(employeeScope)).toBe(false);
 expect(isAllowedSharedScope(employeeScope+':image:123')).toBe(false);
});
it('denies Laura, unrelated managers, duplicate links, missing permission and wrong roles',async()=>{
 for(const i of [7,8,9]){
  await login(i);
  for(const q of ['','?access','?image=document&id=direct'])expect((await read(q)).status).toBe(403);
 }
 expect(identifyViewer([...people,{...people[0],id:'copy'}],users[0],true)).toBeUndefined();
 expect(identifyViewer(people,users[6],false)).toBeUndefined();
 expect(identifyViewer(people,{...users[0],role:'Reception'},true)).toBeUndefined();
 expect(identifyViewer(people,{...users[0],active:false},true)).toBeUndefined();
});
it('checks form origin, level, reporting relationships and invalid dates',async()=>{
 await login(0);const p=await person('separate');
 expect((await write(p,{origin:'https://other.invalid'})).status).toBe(403);
 for(const change of [{reportsTo:'separate'},{reportsTo:'unknown'},{startDate:'2025-02-31'},{level:'Leadership' as const},{active:false},{expiries:[{key:'pending',date:'2027-02-01'}]}])
  expect((await write({...p,...change})).ok).toBe(false);
 expect((await write(p,{file:Buffer.from('bad file')})).status).toBe(400);
});
it('links training by ID, limits ID photos and warnings to direct reports and preserves revisions',async()=>{
 await login(6);expect((await list()).people).toEqual([]);
 await login(0);const p=await person(),other=await person('separate'),boss=await person('person-mario');
 expect(p.courses).toHaveLength(1);
 expect(p.courses[0]).toMatchObject({title:'Opening',status:'CERTIFIED',date:'2025-01-01',by:'Examiner'});
 const file=await sharp({create:{width:12,height:12,channels:3,background:'orange'}}).png().toBuffer();
 const update={...p,comments:'Private observation',reportsTo:manager,expiries:[{key:p.courses[0].key,date:'2027-01-01'}]};
 expect((await write(update,{file})).status).toBe(200);
 expect((await write(update)).status).toBe(409);
 expect((await write(await person(manager),{action:'retire'})).ok).toBe(false);
 await login(6);
 const data=await list();expect(data.people.map(p=>p.id)).toEqual(['direct']);
 const current=data.people[0];expect(current.expiries).toEqual(update.expiries);
 expect((await read('?image=document&id=direct')).headers.get('content-type')).toBe('image/webp');
 expect((await read('?image=document&id=separate')).status).toBe(404);
 for(const hidden of [boss,other])expect((await write(hidden,{note})).status).toBe(403);
 expect((await write({...current,reportsTo:''})).status).toBe(403);
 expect((await write(current,{note:{...note,stage:'Dismissal'}})).status).toBe(403);
 expect((await write(current,{action:'retire'})).status).toBe(403);
 expect((await write(current,{note})).status).toBe(200);
 await login(4);expect((await write(boss,{note})).status).toBe(403);
 const reviewed=await person();
 expect(reviewed.discipline[0]).toMatchObject({...note,by:users[6].displayName});
 expect((await write(reviewed,{action:'retire'})).status).toBe(403);
 expect((await write(reviewed,{note:{...note,stage:'Dismissal'}})).status).toBe(403);
 await login(3);expect((await write({...reviewed,reportsTo:''},{note:{...note,stage:'Dismissal'}})).status).toBe(200);
 await login(6);expect((await list()).people).toEqual([]);expect((await read('?image=document&id=direct')).status).toBe(404);
 await login(0);
 expect((await write(await person(),{action:'retire'})).status).toBe(200);
 expect((await person()).active).toBe(false);
 expect((await write(await person(),{action:'restore'})).status).toBe(200);
 expect((await person()).discipline.map(d=>d.stage)).toEqual(['Written warning','Dismissal']);
 const raw=JSON.stringify((await getSharedDocumentRaw('tools'))?.state);
 expect(raw).toContain('history');expect(raw).not.toMatch(/Private observation|Confidential entry|expiries|reportsTo/);
 expect(((await getSharedDocumentRaw(employeeScope))?.state as {entries:unknown[]}).entries).toHaveLength(5);
});

it('offers only published programs to assigners and maps progress by stable module ID',async()=>{
 await login(0);
 const owner=await list();
 expect(owner.programs).toEqual([{id:'one',name:'Bar · v2',modules:[{id:'a',title:'Opening'}]}]);
 expect(owner.revision).toBeGreaterThan(0);
 expect((await person()).courses[0]).toMatchObject({programId:'one',moduleId:'a',status:'CERTIFIED'});
 await login(6);
 expect((await list()).programs).toEqual([]);
});
it('stores attachments privately with a warning and appends later evidence without changing its text',async()=>{
 await login(0);
 const p=await person('separate');
 const pdf=new File(['%PDF-1.4 example %%EOF'],'notice.pdf',{type:'application/pdf'});
 const photo=await sharp({create:{width:12,height:12,channels:3,background:'orange'}}).png().toBuffer();
 const png=new File([new Uint8Array(photo)],'visit.png',{type:'image/png'});
 expect((await write({...p,reportsTo:manager},{note,attachments:[pdf,png]})).status).toBe(200);
 await login(6);
 const saved=await person('separate'),row=saved.discipline[0];
 expect(row.files.map(f=>f.name)).toEqual(['notice.pdf','visit.png']);
 const link='?id=separate&file='+row.files[0].id;
 const response=await read(link);
 expect(response.headers.get('content-disposition')).toContain('attachment;');
 expect(response.headers.get('cache-control')).toContain('no-store');
 expect(await response.text()).toBe(await pdf.text());
 expect((await read('?id=direct&file='+row.files[0].id)).status).toBe(404);
 expect((await write(saved,{entryId:row.entryId,attachments:[png]})).status).toBe(200);
 await login(0);
 const final=await person('separate');
 expect(final.discipline).toHaveLength(1);
 expect(final.discipline[0]).toMatchObject({...note,at:row.at,by:row.by});
 expect(final.discipline[0].files).toHaveLength(3);
 expect(final.discipline[0].files[2].by).toBe(users[6].displayName);
 expect(JSON.stringify(await getSharedDocumentRaw('tools'))).not.toContain('notice.pdf');
 expect(isAllowedSharedScope(employeeScope+':file:'+row.files[0].id)).toBe(false);
 expect((await write({...final,reportsTo:''})).status).toBe(200);
 await login(6);expect((await read(link)).status).toBe(404);
 await login(7);expect((await read(link)).status).toBe(403);
 await login(0);expect((await read(link)).status).toBe(200);
});
it('rejects invalid files, excessive uploads, forged targets and stale retries',async()=>{
 await login(0);const p=await person('separate');
 const pdf=new File(['%PDF-1.4 example %%EOF'],'notice.pdf');
 const attachments=[pdf];
 for(const invalid of [{attachments},{attachments,entryId:'other'},{note,attachments,entryId:p.discipline[0].entryId},
  {note,attachments:[new File(['fake'],'bad.pdf')]},{note,attachments:Array(9).fill(pdf)}])
  expect((await write(p,invalid)).status).toBe(400);
 expect((await write(p,{note,attachments:[new File([new Uint8Array(4000001)],'large.pdf')]})).status).toBe(413);
 expect((await person('separate')).version).toBe(p.version);
 expect((await write(p,{note,attachments})).status).toBe(200);
 expect((await write(p,{note,attachments})).status).toBe(409);
});

it('lets Michael manage reporting lines only for profiles he already sees, without broadening OPS rights',async()=>{
 await login(0);
 const leadership=await list(),boss=await person('person-mario'),otherOps=await person(people[5].id);
 await login(4);
 const data=await list(),p=await person();
 expect(data).toMatchObject({level:'OPS',canSetReportsTo:true,canCreate:false});
 expect(data.managers).toEqual(leadership.managers);
 expect(data.managers.every(m=>Object.keys(m).sort().join(',')==='id,level,name')).toBe(true);
 for(const hidden of [boss,otherOps])expect((await write({...hidden,reportsTo:manager})).status).toBe(403);
 for(const reportsTo of ['direct','separate','unknown','volunteer'])
  expect((await write({...p,reportsTo})).ok).toBe(false);
 expect((await write({...p,reportsTo:manager},{action:'retire'})).status).toBe(403);
 expect((await write({...p,reportsTo:manager},{note:{...note,stage:'Dismissal'}})).status).toBe(403);
 expect((await write({...p,reportsTo:manager})).status).toBe(200);
 expect((await person()).reportsTo).toBe(manager);
 expect((await write({...p,reportsTo:''})).status).toBe(409);
 await login(6);
 expect((await list()).canSetReportsTo).toBe(false);
 expect((await person()).reportsTo).toBe(manager);
 expect((await write({...await person(),reportsTo:''})).status).toBe(403);
 await login(5);
 expect((await list()).managers.some(m=>m.id===boss.id)).toBe(false);
 expect((await write({...await person(),reportsTo:'person-michael'})).status).toBe(403);
 await login(4);
 expect((await write({...await person(),reportsTo:boss.id})).status).toBe(200);
 await login(6);
 expect((await list()).people).toEqual([]);
 await login(0);
 expect((await person()).reportsTo).toBe(boss.id);
 await login(4);
 expect((await write({...await person(),reportsTo:''})).status).toBe(200);
 expect((await person()).reportsTo).toBe('');
});
