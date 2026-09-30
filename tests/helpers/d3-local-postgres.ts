import {spawn,spawnSync} from "node:child_process";
import {join} from "node:path";
import {readFileSync} from "node:fs";

// Never accepts a managed host, connection string, token, or password. A caller
// explicitly opts into a disposable loopback-only database and existing binary.
export const d3LocalPostgresEnabled=Boolean(process.env.D3_LOCAL_PG_BIN);
const database="houseos_d3_contract_test";
function command(admin=false){
 if(!d3LocalPostgresEnabled)throw new Error("Explicit local Postgres test runtime required.");
 const port=process.env.D3_LOCAL_PG_PORT||"55439";if(!/^\d{4,5}$/.test(port))throw new Error("Invalid local test port.");
 const inherited:NodeJS.ProcessEnv={...process.env};
 for(const key of Object.keys(inherited))if(key.startsWith("PG")||key==="DATABASE_URL")delete inherited[key];
 return{bin:join(process.env.D3_LOCAL_PG_BIN!,"psql.exe"),args:["-h","127.0.0.1","-p",port,"-U","postgres","-d",admin?"postgres":database,"-X","-q","-A","-t","-v","ON_ERROR_STOP=1"],env:{...inherited,PGHOST:"127.0.0.1",PGDATABASE:database,PGOPTIONS:"-c timezone=UTC"}};
}
export function pg(sql:string,admin=false){const {bin,args,env}=command(admin),result=spawnSync(bin,args,{input:sql,encoding:"utf8",env,windowsHide:true,maxBuffer:8_000_000});if(result.status!==0)throw new Error(result.stderr||result.error?.message||"Local Postgres failure");return result.stdout.trim()}
export function pgAsync(sql:string){const {bin,args,env}=command();return new Promise<string>((resolve,reject)=>{const child=spawn(bin,args,{env,windowsHide:true});let output="",error="";child.stdout.on("data",chunk=>output+=chunk);child.stderr.on("data",chunk=>error+=chunk);child.on("error",reject);child.on("exit",code=>code===0?resolve(output.trim()):reject(new Error(error)));child.stdin.end(sql)})}
export const sqlText=(value:string)=>`'${value.replaceAll("'","''")}'`;
export const sqlJson=(value:unknown)=>`${sqlText(JSON.stringify(value))}::jsonb`;
export function pgJson<T=Record<string,unknown>>(sql:string):T{return JSON.parse(pg(sql)) as T}
export function initializeD3LocalDatabase(){
 // Disposable database only: its fixed name is never supplied by the operator.
 pg(`select pg_terminate_backend(pid) from pg_stat_activity where datname='${database}' and pid<>pg_backend_pid();`,true);
 pg(`drop database if exists ${database};`,true);pg(`create database ${database};`,true);
 pg("do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if; if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$; grant usage on schema public to anon,authenticated,service_role;");
 for(const file of ["0002_runtime_infrastructure.sql","0017_house_physics_registry.sql","0018_house_physics_privilege_hardening.sql","0019_house_physics_learning_candidates.sql","0020_house_physics_learning_privilege_hardening.sql","0021_house_physics_learning_evidence_reference_fix.sql","0022_house_physics_learning_atomic_materialization.sql"])pg(readFileSync(join(process.cwd(),"database/migrations",file),"utf8"));
}
