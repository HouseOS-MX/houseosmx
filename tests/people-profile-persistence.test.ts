import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {beforeAll,beforeEach,afterEach,expect,it,vi} from 'vitest';
import type {ToolsState} from '@/domain/tools';
import type {StoredUser} from '@/server/house-store';
import {profileFixture,renamedProfile} from './helpers/people-profile-fixture';
const f=vi.hoisted(()=>({token:'',interleave:null as null|(()=>Promise<void>),failure:'' as ''|'before'|'after',attempts:0}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:f.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/server/house-store',async()=>{const actual=await vi.importActual<typeof import('@/server/house-store')>('@/server/house-store');return {...actual,saveSharedDocument:async(...args:Parameters<typeof actual.saveSharedDocument>)=>{
 if(args[0]==='tools'){
  f.attempts++;if(f.interleave){const action=f.interleave;f.interleave=null;await action();}
  if(f.failure==='before'){f.failure='';const {ProviderUnavailableError}=await import('@/server/provider-errors');throw new ProviderUnavailableError({code:'SUPABASE_TIMEOUT',message:'Synthetic unavailable storage',requestId:'synthetic',durationMs:10});}
 }
 const result=await actual.saveSharedDocument(...args);
 if(args[0]==='tools'&&f.failure==='after'){f.failure='';const {ProviderUnavailableError}=await import('@/server/provider-errors');throw new ProviderUnavailableError({code:'SUPABASE_TIMEOUT',message:'Synthetic response lost after commit',requestId:'synthetic',durationMs:10});}
 return result;
}};});
import {GET,PUT} from '@/app/api/shared/[scope]/route';
import {createUser,createSession,getSharedDocument,storageMode} from '@/server/house-store';
import {saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
import {toolsWriteBody} from '@/domain/tools-write';
let owner:StoredUser,second:StoredUser,denied:StoredUser,initial:ToolsState;
const read=async()=>{const d=await getSharedDocument('tools');return {...d!,state:d!.state as ToolsState};};
const signIn=async(user:StoredUser)=>{f.token=(await createSession(user.id)).token;};
const send=(state:ToolsState,revision:number,before:ToolsState)=>PUT(new Request('https://isolated.invalid/api/shared/tools',{method:'PUT',headers:{'content-type':'application/json'},body:toolsWriteBody(before,state,revision)}),{params:Promise.resolve({scope:'tools'})});
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'houseos-profile-save-')),'isolated.sqlite'));expect(storageMode()).toBe('sqlite');
 owner=await createUser('Synthetic Owner','Owner','8642','21');second=await createUser('Synthetic Manager','General Manager','9753','22');denied=await createUser('Synthetic Viewer','Volunteer','1357','23');
 initial=profileFixture();initial.scheduleAssignments[0].end=initial.scheduleAssignments[0].start;initial.people.push(...[owner,second,denied].map((user,i)=>({id:'synthetic-actor-'+i,name:user.displayName,authUserId:user.id,userCode:user.userCode,active:true,primaryFunction:'Management' as const,functions:['Management' as const],phone:''})));
 for(const user of[owner,second])await setUserAccessAssignment(user.id,{permissions:'ALL',properties:['8335835769864192']},'Synthetic fixture');
 await setUserAccessAssignment(denied.id,{permissions:['SCHEDULE_PROPERTY_VIEW'],properties:['8335835769864192']},'Synthetic fixture');
});
beforeEach(async()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-18T14:00:00Z');const d=await getSharedDocument('tools');expect(seed('tools',initial,d?.revision||0,'Synthetic fixture').ok).toBe(true);f.failure='';f.interleave=null;f.attempts=0;await signIn(owner);});
afterEach(()=>vi.useRealTimers());

it('persists the real delta route once, preserves sixteen identities/history and returns canonical names to a second authorized reader',async()=>{
 const before=await read(),response=await send(renamedProfile(before.state),before.revision,before.state);expect(response.status).toBe(200);const saved=await response.json();expect(saved.revision).toBe(before.revision+1);expect(saved.state.people[0]).toMatchObject({id:'synthetic-person',name:'Synthetic Renamed',authUserId:'synthetic-login',userCode:'54',photo:'saved-photo-reference'});expect(f.attempts).toBe(1);
 expect(saved.state.scheduleAssignments.map(({person:_,humanAttribution:__,...row}:Record<string,unknown>)=>row)).toEqual(before.state.scheduleAssignments.map(({person:_,humanAttribution:__,...row})=>row));
 expect(saved.state.scheduleAssignments.filter((row:{personId:string})=>row.personId==='synthetic-person')).toHaveLength(16);
 for(const key of Object.keys(before.state).filter(key=>!['people','scheduleAssignments'].includes(key)))expect(saved.state[key]).toEqual(before.state[key as keyof ToolsState]);
 for(const user of[owner,second]){await signIn(user);const reopened=await GET(new Request('https://isolated.invalid/api/shared/tools'),{params:Promise.resolve({scope:'tools'})});expect(reopened.status).toBe(200);const body=await reopened.json();expect(body.revision).toBe(saved.revision);expect(body.state.people[0].name).toBe('Synthetic Renamed');}
 const ledger=(await getSharedDocument('audit-ledger'))?.state as {entries:{scope:string;actorUserId:string;changedKeys:string[]}[]};expect(ledger.entries.some(entry=>entry.scope==='tools'&&entry.actorUserId===owner.id&&entry.changedKeys.includes('people'))).toBe(true);
});
it('rejects unauthorized and wrong-property profile writes without persistence',async()=>{
 const before=await read();await signIn(denied);expect((await send(renamedProfile(before.state),before.revision,before.state)).status).toBe(403);expect(f.attempts).toBe(0);
 await setUserAccessAssignment(denied.id,{permissions:'ALL',properties:['other-property']},'Synthetic fixture');expect((await send(renamedProfile(before.state),before.revision,before.state)).status).toBe(403);expect((await read()).revision).toBe(before.revision);
 await setUserAccessAssignment(denied.id,{permissions:['SCHEDULE_PROPERTY_VIEW'],properties:['8335835769864192']},'Synthetic fixture');
});
it('returns a real CAS conflict, preserves concurrent work and supports an explicit reviewed retry',async()=>{
 const before=await read();f.interleave=async()=>{const d=await read();seed('tools',{...d.state,people:d.state.people.map(row=>row.id==='synthetic-other-one'?{...row,notes:'Concurrent protected note'}:row)},d.revision,'Synthetic second actor');};
 expect((await send(renamedProfile(before.state),before.revision,before.state)).status).toBe(409);const current=await read();expect(current.state.people[0].name).toBe('Synthetic Original');expect(current.state.people[1].notes).toBe('Concurrent protected note');
 expect((await send(renamedProfile(current.state),current.revision,current.state)).status).toBe(200);expect((await read()).state.people[1].notes).toBe('Concurrent protected note');
});
it.each(['before','after'] as const)('keeps a storage failure %s commit unconfirmed and relies on canonical readback, not automatic replay',async failure=>{
 const before=await read();f.failure=failure;const response=await send(renamedProfile(before.state),before.revision,before.state);expect(response.status).toBe(503);expect(f.attempts).toBe(1);const current=await read();expect(current.revision).toBe(before.revision+(failure==='after'?1:0));expect(current.state.people[0].name).toBe(failure==='after'?'Synthetic Renamed':'Synthetic Original');
 if(failure==='after'){expect((await send(renamedProfile(before.state),before.revision,before.state)).status).toBe(409);expect(f.attempts).toBe(1);}
});
