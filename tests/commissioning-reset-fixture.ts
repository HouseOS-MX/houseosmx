import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
export const OWNER='11111111-1111-4111-8111-111111111111',OTHER='22222222-2222-4222-8222-222222222222',PROPERTY='8335835769864192';
export const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export async function fixtureDatabase(){
 const db=new PGlite();
 await db.exec("create role anon;create role authenticated;create role service_role;create table houseos_users(id uuid primary key,display_name text,role text,active boolean);create table houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);");
 await db.exec(readFileSync('database/migrations/0006_binding_layer.sql','utf8'));
 await db.exec(readFileSync('database/migrations/0016_requirement_relationships.sql','utf8'));
 await db.exec(readFileSync('database/proposals/commissioning_reset.sql','utf8'));
 await reset(db);return db;
}
export async function document(db:PGlite,scope:string,state:unknown,revision=1){await db.query('insert into houseos_shared_documents values($1,$2,$3::jsonb,now(),\'Synthetic\') on conflict(scope) do update set state_json=excluded.state_json,revision=excluded.revision',[scope,revision,JSON.stringify(state)]);}
export async function reset(db:PGlite){
 await db.exec('delete from houseos_operational_events;delete from houseos_requirements;delete from houseos_shared_documents;delete from houseos_users;');
 await db.query("insert into houseos_users values($1,'Synthetic Owner','Owner',true),($2,'Synthetic Front Desk','Reception',true)",[OWNER,OTHER]);
 await document(db,'house',{operatingDate:'2026-11-10',rooms:{SAFE:'READY',BLOCK:'BLOCKED'},tasks:[],developmentTaskArchive:[],guestCases:[{id:'genuine-case',status:'OPEN',blockedUnitIds:['physical-bed']}],cashRequests:[{id:'real-finance-marker',status:'APPROVED'}]});
 await document(db,'tools',{people:[{id:'person',name:'Synthetic Person'}],scheduleAssignments:[{id:'published',status:'PUBLISHED'}],calendarEvents:[{id:'real-activity',status:'PUBLISHED'}],photos:['preserve']});
 await document(db,'operating-mode',{propertyId:PROPERTY,mode:'DEVELOPMENT',history:[]});await document(db,'requirement-lifecycle-v1',{controls:{}});
}
export async function requirement(db:PGlite,n:number,extra:Record<string,unknown>={},generated=true){
 const row={id:id(n),requirement_key:'synthetic-'+n,property_id:PROPERTY,source:'CLOUDBEDS',source_ref:'stayover:reservation-'+n+':unit-'+n+':2026-10-01',subject_type:'ROOM',subject_id:'unit-'+n,observation:'SYNTHETIC PRIVATE SOURCE',required_outcome:'SYNTHETIC PRIVATE OUTCOME',priority:'NORMAL',status:'OPEN',owner_function:'Cleaning',assigned_person_id:null,deadline:'2026-10-01T15:00:00Z',room_id:'SAFE',guest_case_id:null,event_id:null,maintenance_id:null,policy_json:{source:'PUBLISHED_STANDARD',standardId:'std-stayover-clean'},evidence_ids:[],verification_json:null,created_at:'2026-10-01T13:00:00Z',updated_at:'2026-10-01T13:00:00Z',satisfied_at:null,related_requirement_ids:[],...extra};
 const keys=Object.keys(row),vals=Object.values(row).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v);
 await db.query('insert into houseos_requirements('+keys.join(',')+') values('+keys.map((_,i)=>'$'+(i+1)).join(',')+')',vals);
 if(generated)await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,requirement_id,actor,payload_json) values($1,now(),$2,'REQUIREMENT_CREATED','CLOUDBEDS','ROOM',$3,$4,'SYSTEM · Requirement engine','{}')",[randomUUID(),PROPERTY,'unit-'+n,id(n)]);
 return row;
}
export async function preview(db:PGlite,actor=OWNER,receipt?:string){return(await db.query<any>('select houseos_preview_commissioning_reset($1,$2,$3) result',[actor,PROPERTY,receipt||null])).rows[0].result;}
export async function execute(db:PGlite,token:string,request:string=randomUUID(),reason='Synthetic commissioning reset',actor=OWNER){return(await db.query<any>('select houseos_reset_commissioning_backlog($1,$2,$3,$4,$5) result',[actor,PROPERTY,request,token,reason])).rows[0].result;}
export async function fixtureRest(db:PGlite,input:string|URL|Request,init?:RequestInit){
 const u=new URL(String(input));if(u.origin!=='https://commissioning.invalid')throw Error('Synthetic network only');
 try{let result;
 if(u.pathname.endsWith('/houseos_preview_commissioning_reset'))result=await preview(db,u.searchParams.get('p_actor')!,u.searchParams.get('p_receipt')||undefined);
 else if(u.pathname.endsWith('/houseos_reset_commissioning_backlog')){const b=JSON.parse(String(init?.body));result=await execute(db,b.p_token,b.p_request,b.p_reason,b.p_actor);}else throw Error('Unexpected fixture request');
 return Response.json(result);
 }catch(e){return Response.json({message:e instanceof Error?e.message:'Synthetic failure'},{status:400});}
}
