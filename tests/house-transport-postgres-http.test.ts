import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {afterEach,expect,it,vi} from 'vitest';
import {getSharedDocumentRaw,saveSharedDocument,getDevelopmentArchivePage} from '@/server/house-store';

afterEach(()=>vi.unstubAllEnvs());
it.skipIf(!process.env.H1B_PSQL)('measures real application HTTP against the proposed RPC backed by disposable PostgreSQL',async()=>{
 if(process.env.H1B_DISPOSABLE_POSTGRES!=='127.0.0.1:55471'||!process.env.H1B_EVIDENCE_DIR)throw Error('Disposable local evidence only');
 const psql=process.env.H1B_PSQL!,out=process.env.H1B_EVIDENCE_DIR!,database=JSON.parse(readFileSync(out+'/postgres-contract.json','utf8')).databaseName;
 if(!/^h1b_archive_contract_\d+$/.test(database))throw Error('Disposable database identity required');
 const query=(sql:string)=>new Promise<string>((resolve,reject)=>{const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('PG'))delete env[key];const p=spawn(psql,['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55471','-U','h1b_test','-d',database],{windowsHide:true,env:{...env,PGCLIENTENCODING:'UTF8'}});let text='',error='';p.stdout.on('data',b=>text+=b);p.stderr.on('data',b=>error+=b);p.on('close',code=>code?reject(Error(error)):resolve(text.trim()));p.stdin.end(sql);});
 const literal=(value:unknown)=>"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";
 const wire:Array<{path:string;method:string;requestBytes:number;responseBytes:number;status:number}>=[];
 let raceNextSave=false;
 const server=createServer(async(request,response)=>{const chunks:Buffer[]=[];for await(const b of request)chunks.push(Buffer.from(b));const raw=Buffer.concat(chunks).toString();try{
  if(request.headers.apikey!=='sb_secret_SYNTHETIC_H1B')throw Error('Synthetic key required');
  const body=raw?JSON.parse(raw):{};let sql:string;
  if(request.url==='/rest/v1/rpc/houseos_get_operational_house')sql='select public.houseos_get_operational_house();';
  else if(request.url==='/rest/v1/rpc/houseos_save_shared_document'){
   if(raceNextSave){raceNextSave=false;await query("update houseos_shared_documents set revision=revision+1 where scope='house';");}
   sql=`select public.houseos_save_shared_document(${literal(body.p_scope)}#>>'{}',${literal(body.p_state)},${Number(body.p_expected_revision)},${literal(body.p_updated_by)}#>>'{}');`;
  }
  else if(request.url==='/rest/v1/rpc/houseos_get_development_archive')sql=`select public.houseos_get_development_archive(${Number(body.p_entry)},${Number(body.p_offset)},${Number(body.p_limit)});`;
  else throw Error('Unexpected RPC');
  const result=await query('set role service_role;'+sql),bytes=Buffer.byteLength(result);wire.push({path:request.url!,method:request.method!,requestBytes:Buffer.byteLength(raw),responseBytes:bytes,status:200});response.writeHead(200,{'content-type':'application/json'}).end(result);
 }catch(error){response.writeHead(500,{'content-type':'application/json'}).end(JSON.stringify({error:String(error)}));}});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address() as {port:number};
 vi.stubEnv('SUPABASE_URL',`http://127.0.0.1:${address.port}`);vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC_H1B');
 try{
  const doc=await getSharedDocumentRaw('house');expect(doc?.state).not.toHaveProperty('developmentTaskArchive');
  const before=await query("select md5((state_json->'developmentTaskArchive')::text) from houseos_shared_documents where scope='house';");
  const saved=await saveSharedDocument('house',{...(doc!.state as object),wireProof:true,developmentTaskArchive:[]},doc!.revision,'SYSTEM');expect(saved.ok).toBe(true);
  const conflict=await saveSharedDocument('house',doc!.state,doc!.revision,'SYSTEM');expect(conflict.ok).toBe(false);
  const current=await getSharedDocumentRaw('house');raceNextSave=true;
  const raced=await saveSharedDocument('house',current!.state,current!.revision,'SYSTEM');expect(raced.ok).toBe(false);expect(!raced.ok&&raced.current?.state).not.toHaveProperty('developmentTaskArchive');
  const page=await getDevelopmentArchivePage(2,0,25);expect(page.entryCount).toBe(40);expect(page.tasks).toHaveLength(25);
  expect(await query("select md5((state_json->'developmentTaskArchive')::text) from houseos_shared_documents where scope='house';")).toBe(before);
  expect(wire.every(x=>x.responseBytes<1_100_000&&x.requestBytes<1_100_000)).toBe(true);
  writeFileSync(out+'/application-postgres-http.json',JSON.stringify({classification:'OBSERVED application HTTP to local RPC harness backed by actual PostgreSQL; no Production or hosted Supabase requests',wire,archiveDigestBefore:before,archiveDigestAfter:before,status:'PASS'},null,2));
 }finally{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
},30_000);
