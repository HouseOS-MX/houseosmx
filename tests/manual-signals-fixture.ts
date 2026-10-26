import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import type {ManualActor,ReviewSource} from '@/domain/manual-signals';
export const OWNER='11111111-1111-4111-8111-111111111111',MANAGER='22222222-2222-4222-8222-222222222222';
export const WELCOME='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',BATHROOM='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',AUTOMATIC='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const actor:ManualActor={actorUserId:OWNER,actorName:'Synthetic Owner',actorUserCode:'01',actorRole:'Owner',capability:'OWNER'};
export const manager:ManualActor={actorUserId:MANAGER,actorName:'Synthetic Operations',actorUserCode:'02',actorRole:'Operations Manager',capability:'MANAGER'};
export const source:ReviewSource={platform:'Hostelworld',score:4.9,scoreScale:10,stayMonth:'2026-10',url:null,publicationDate:null,publicationVerified:false,text:'the staff at reception were rude and often appeared moody when asking them questions.\n\nThe showers were covered in mould.'};
export function registration(){return {operationId:randomUUID(),action:'REGISTER',source,issues:[
 {title:'Reported poor reception service',standardId:WELCOME,evidence:'the staff at reception were rude and often appeared moody when asking them questions.',responsibleFunction:'Front Desk / Operations',nextAction:'Review service quality and relevant shifts without assigning individual blame without evidence.',followUpDate:null,severity:'ATTENTION'},
 {title:'Reported mould in guest showers',standardId:BATHROOM,evidence:'The showers were covered in mould.',responsibleFunction:'Housekeeping / Maintenance',nextAction:'Inspect guest showers promptly, document findings, correct confirmed mould and verify correction.',followUpDate:null,severity:'ATTENTION'},
 ]};}
export function update(id:string,revision=1,status='ACTIVE'){return {operationId:randomUUID(),action:'UPDATE',signalId:id,expectedRevision:revision,status,note:'Synthetic investigation evidence recorded.',actionTaken:'',verificationEvidence:'',verified:false,reason:'',nextAction:'Complete the inspection and verify the correction.',followUpDate:null};}
export async function fixtureDatabase(dataDir?:string){
 const db=new PGlite(dataDir);
 if((await db.query<{t:string|null}>("select to_regclass('public.houseos_users')::text t")).rows[0].t)return db;
 await db.exec("create role anon;create role authenticated;create role service_role;create table public.houseos_users(id uuid primary key,role text not null,active boolean not null);");
 const binding=readFileSync('database/migrations/0006_binding_layer.sql','utf8'),start=binding.indexOf('create table if not exists public.houseos_operational_events');
 await db.exec(binding.slice(start,binding.indexOf('\n);',start)+4));
 const backbone=readFileSync('database/migrations/0010_three_s_intelligence_backbone.sql','utf8');await db.exec(backbone.slice(0,backbone.indexOf('alter table public.houseos_requirements')));
 await db.exec("alter table public.houseos_operational_events add column signal_id uuid references public.houseos_signals(id);alter table public.houseos_operational_events add column standard_id uuid references public.houseos_standards(id);grant usage on schema public to service_role;grant select on public.houseos_users to service_role;grant select,insert,update on public.houseos_signals,public.houseos_standards,public.houseos_operational_events to service_role;");
 const migration=readdirSync('database/migrations').find(f=>f.endsWith('_manual_signal_lifecycle.sql'))!;
 await db.exec(readFileSync('database/migrations/'+migration,'utf8'));
 await reset(db);return db;
}
export async function reset(db:PGlite){
 await db.exec("delete from public.houseos_operational_events;delete from public.houseos_signals;delete from public.houseos_standards;delete from public.houseos_users;");
 await db.query("insert into public.houseos_users values($1,'Owner',true),($2,'Operations Manager',true)",[OWNER,MANAGER]);
 await db.query("insert into public.houseos_standards(id,standard_key,property_id,domain,title,statement,status)values($1,'guest_human_welcome','8335835769864192','GUEST_EXPERIENCE','Human welcome','A human welcome.','ACTIVE'),($2,'bathroom_clean_encounter','8335835769864192','HOUSEKEEPING','Clean when encountered','Clean guest bathrooms.','ACTIVE')",[WELCOME,BATHROOM]);
 await db.query("insert into public.houseos_signals(id,signal_key,property_id,signal_type,polarity,domain,title,summary,severity,status)values($1,'turnover-readiness','8335835769864192','PATTERN','NEUTRAL','HOUSEKEEPING','Synthetic automatic signal','Canonical source metric','WATCH','ACTIVE')",[AUTOMATIC]);
}
export async function rpc(db:PGlite,command:unknown,who:ManualActor=actor,property='8335835769864192'){
 const r=await db.query<{result:{signalIds:string[];sourceId:string;created:number;duplicates:number;revision?:number;replayed?:boolean;unchanged?:boolean}}>('select public.houseos_operate_manual_signal($1,$2::jsonb,$3::jsonb) result',[property,JSON.stringify(who),JSON.stringify(command)]);return r.rows[0].result;
}
