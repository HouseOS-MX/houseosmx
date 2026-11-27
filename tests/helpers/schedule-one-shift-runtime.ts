import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {vi} from 'vitest';
import type {StoredUser} from '@/server/house-store';
import type {ToolsState} from '@/domain/tools';
import type {AccessProfile} from '@/config/access/permissions';
const sharedTrace=vi.hoisted(()=>({token:'',phase:'SETUP',fullReads:0,fields:[] as string[][],fieldBytes:0,writeCount:0,readCount:0,clientBytes:0,lastRead:null as Record<string,unknown>|null,lastReceipt:null as Record<string,unknown>|null,loseReply:false,beforeSave:null as null|(()=>Promise<void>),afterWrite:null as null|(()=>Promise<void>),network:{rtt:0,bytesPerMs:Infinity}}));
export const trace=sharedTrace;
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>trace.token?{value:trace.token}:undefined})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/server/house-store',async()=>{const actual=await vi.importActual<typeof import('@/server/house-store')>('@/server/house-store');return {...actual,getSharedDocument:async(...args:Parameters<typeof actual.getSharedDocument>)=>{if(trace.phase==='READBACK'&&args[0]==='tools')trace.fullReads++;return actual.getSharedDocument(...args)},readSharedDocumentFields:async(...args:Parameters<typeof actual.readSharedDocumentFields>)=>{const doc=await actual.readSharedDocumentFields(...args);if(trace.phase==='READBACK'&&args[0]==='tools'){trace.fields.push([...args[1]]);trace.fieldBytes+=Buffer.byteLength(JSON.stringify(doc?.state))}return doc;},saveSharedDocument:async(...args:Parameters<typeof actual.saveSharedDocument>)=>{if(args[0]==='tools'&&trace.beforeSave){const work=trace.beforeSave;trace.beforeSave=null;await work()}return actual.saveSharedDocument(...args)}};});
import * as store from '@/server/house-store';
import {getSharedDocument as physical,saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {GET,PATCH} from '@/app/api/schedule/route';
import {GET as fullGET} from '@/app/api/shared/[scope]/route';
import {assignResponsibility,ensureOperatingWeek} from '@/domain/schedule-responsibilities';
import {scheduleAccessIdentity} from '@/domain/schedule-assignment-readback';
export const property='8335835769864192',week='2026-11-30',targetId='SYN-SHIFT-TARGET';
export let manager:StoredUser,reader:StoredUser,initial:ToolsState;
export async function setupShiftRuntime(){
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','VERCEL_ENV'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',join(mkdtempSync(join(tmpdir(),'one-shift-proof-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 if(store.storageMode()!=='sqlite')throw Error('Isolated SQLite required');
 manager=await store.createUser('Synthetic shift manager','General Manager','8216','71');reader=await store.createUser('Synthetic shift reader','Reception','9364','72');
 const people=Array.from({length:53},(_,i)=>({id:'SYN-P-'+i,name:'Synthetic worker '+i,phone:'',email:'',active:true,primaryFunction:'Front Desk' as const,functions:['Front Desk' as const],...(i===0?{authUserId:manager.id}:{})}));
 let state:ToolsState={scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{[week]:{weekStart:week,status:'DRAFT'}},people,calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
 state=assignResponsibility(ensureOperatingWeek(state,week),week,'FD-STAFF-AM',week,people[0].id,()=>targetId);
 state.scheduleAssignments.push(...Array.from({length:173},(_,i)=>({id:'SYN-OLD-'+i,date:'2020-01-01',function:'Front Desk' as const,position:'Synthetic archived duty',person:people[(i+1)%53].name,personId:people[(i+1)%53].id,start:'07:00',end:'14:00',location:'Synthetic',status:'ARCHIVED' as const})));
 // Readback must not load these unrelated, realistically populated records.
 state.eventPlans=Array.from({length:24},(_,i)=>({id:'SYN-PLAN-'+i,eventId:'SYN-EVENT-'+i,status:'DRAFT',intention:'Synthetic '.repeat(140),guestPromise:'Synthetic preserved promise',notes:'Synthetic history '.repeat(80),dependencies:[],contingencies:[],contentCapture:[],closeConditions:[]} as ToolsState['eventPlans'][number]));
 initial=state;await setUserAccessAssignment(manager.id,{permissions:'ALL',properties:[property]},'Synthetic fixture');await setUserAccessAssignment(reader.id,{permissions:['SCHEDULE_PROPERTY_VIEW'],properties:[property]},'Synthetic fixture');await resetShiftRuntime();
}
export async function resetShiftRuntime(state=initial){trace.phase='SETUP';trace.beforeSave=null;trace.afterWrite=null;trace.loseReply=false;trace.network={rtt:0,bytesPerMs:Infinity};const prior=physical('tools');if(!seed('tools',structuredClone(state),prior?.revision??0,'Synthetic fixture').ok)throw Error('Synthetic reset failed');await setUserAccessAssignment(manager.id,{permissions:'ALL',properties:[property]},'Synthetic fixture');await signIn(manager);resetTrace();}
export function resetTrace(){trace.fullReads=0;trace.fields=[];trace.fieldBytes=0;trace.writeCount=0;trace.readCount=0;trace.clientBytes=0;trace.lastReceipt=null;trace.lastRead=null;}
export async function signIn(user:StoredUser){trace.token=(await store.createSession(user.id)).token;}
export async function canonical(){const doc=(await store.getSharedDocument('tools'))!;return {...doc,state:doc.state as ToolsState};}
export function physicalTools(){return physical('tools')!;}
export async function replaceTools(state:ToolsState){const before=physicalTools();if(!seed('tools',state,before.revision,'Synthetic concurrent actor').ok)throw Error('Synthetic CAS failed')}
export async function accessIdentity(){const p=await resolvedAccessProfileForUser(manager);if(!p)throw Error('Synthetic profile absent');return scheduleAccessIdentity(manager,p)}
export const transport:typeof fetch=async(input,init)=>{
 const url=new URL(String(input),'http://isolated.test');let response:Response;
 if(init?.method==='PATCH'){trace.phase='SAVE';trace.writeCount++;response=await PATCH(new Request(url,{method:'PATCH',headers:{'content-type':'application/json'},body:String(init.body)}));trace.lastReceipt=await response.clone().json();if(trace.afterWrite){const work=trace.afterWrite;trace.afterWrite=null;await work()}if(trace.loseReply){trace.loseReply=false;throw new TypeError('Synthetic reply lost after actual write')}}
 else{trace.phase='READBACK';trace.readCount++;response=url.pathname==='/api/schedule'?await GET(new Request(url)):await fullGET(new Request(url),{params:Promise.resolve({scope:'tools'})});const data=await response.clone().json();trace.lastRead={status:response.status,error:data.error,scope:data.scope,kind:data.kind,revision:data.revision};}
 const bytes=Buffer.byteLength(await response.clone().text());if(init?.method!=='PATCH')trace.clientBytes+=bytes;
 const delay=trace.network.rtt+bytes/trace.network.bytesPerMs;if(delay>0)await new Promise(r=>setTimeout(r,delay));return response;
};
export function closeShiftRuntime(){(globalThis as {__houseOsDb?:{close:()=>void}}).__houseOsDb?.close();delete (globalThis as {__houseOsDb?:unknown}).__houseOsDb;vi.unstubAllEnvs()}
