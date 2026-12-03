import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {once} from 'node:events';
import {it,expect,vi} from 'vitest';
import {database,house,seed,snapshot} from './helpers/front-desk-bounded-save-fixture';
import {getSharedDocumentRaw,saveSharedDocument} from '@/server/house-store';
import * as transport from '@/server/house-save-transport';

// Opt-in benchmark: real application fetch/JSON/SQL, disposable PGlite and
// loopback HTTP. Controlled transport delays are not phone/Wi-Fi measurements.
it.skipIf(!process.env.HOUSE_AUDIT_BENCHMARK)('measures repeated full versus retained-audit HTTP saves without changing results',async()=>{
 const db=await database(false);await db.exec(readFileSync('database/proposals/house_retained_audit_save.sql','utf8'));
 const fixture={...house(),auditTrail:Array.from({length:279},(_,i)=>({id:'OLD-'+i,before:i<35?'x'.repeat(200000):'original',after:i<35?'y'.repeat(200000):'retained',actor:'Synthetic original'})),guestCases:Array.from({length:100},(_,i)=>({id:'CASE-'+i,detail:'z'.repeat(13000),status:'OPEN'})),beds:Array.from({length:30},(_,i)=>({id:'BED-'+i,status:'TURNOVER'})),rooms:{r1:'BLOCKED'},unknownField:{preserved:true}};
 let bytesPerSecond=20_000_000;
 const wire:Array<{path:string;requestBytes:number;responseBytes:number}>=[],pending=new Set<Promise<void>>();
 const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
 const server=createServer((request,response)=>{
  const task=(async()=>{
   const chunks:Buffer[]=[];for await(const chunk of request)chunks.push(Buffer.from(chunk));const raw=Buffer.concat(chunks).toString();
   try{
    expect(request.headers.apikey).toBe('sb_secret_SYNTHETIC_ONLY');
    const body=raw?JSON.parse(raw):{},path=request.url!;let result:unknown;
    await delay(20+Buffer.byteLength(raw)/bytesPerSecond*1000);
    if(path==='/rest/v1/rpc/houseos_get_operational_house')result=(await db.query<any>("select jsonb_build_object('scope',scope,'revision',revision,'state',state_json-'developmentTaskArchive','updatedAt',updated_at,'updatedBy',updated_by) doc from houseos_shared_documents where scope='house'")).rows[0].doc;
    else if(path==='/rest/v1/rpc/houseos_save_shared_document')result=(await db.query<any>('select houseos_save_shared_document($1,$2::jsonb,$3,$4) result',[body.p_scope,JSON.stringify(body.p_state),body.p_expected_revision,body.p_updated_by])).rows[0].result;
    else if(path==='/rest/v1/rpc/houseos_save_house_retaining_audit')result=(await db.query<any>('select houseos_save_house_retaining_audit($1::jsonb,$2::jsonb,$3,$4) result',[JSON.stringify(body.p_state),JSON.stringify(body.p_audit_additions),body.p_expected_revision,body.p_updated_by])).rows[0].result;
    else throw Error('Unexpected non-fixture request');
    const text=JSON.stringify(result);wire.push({path,requestBytes:Buffer.byteLength(raw),responseBytes:Buffer.byteLength(text)});
    await delay(20+Buffer.byteLength(text)/bytesPerSecond*1000);
    response.writeHead(200,{'content-type':'application/json'}).end(text);
   }catch(error){response.writeHead(500).end(JSON.stringify({message:String(error)}));}
  })();pending.add(task);void task.finally(()=>pending.delete(task));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');const port=(server.address() as {port:number}).port;
 for(const key of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(key,'');
 vi.stubEnv('SUPABASE_URL',`http://127.0.0.1:${port}`);vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC_ONLY');
 const original=transport.retainedHouseAuditTransport,selection=vi.spyOn(transport,'retainedHouseAuditTransport');
 const results:Array<Record<string,unknown>>=[];
 try{
  for(const [connection,rate] of [['normal',20_000_000],['constrained',4_000_000]] as const){
   bytesPerSecond=rate;
   for(const variant of ['before','after']){
    selection.mockImplementation(variant==='before'?()=>null:original);
    for(let n=0;n<3;n++){
     await Promise.all([...pending]);await db.exec('truncate houseos_shared_documents,houseos_operational_events');await seed(db,fixture);
     const at=performance.now(),wireStart=wire.length;let outcome='UNCONFIRMED',errorCode:string|undefined;
     try{
      const saved=await saveSharedDocument('house',{...fixture,rooms:{r1:'BLOCKED',r2:'UNKNOWN'}},7,'SYSTEM · Synthetic benchmark');
      if(saved.ok){expect((saved.document.state as any).auditTrail).toEqual(fixture.auditTrail);outcome='CONFIRMED';}
     }catch(error){errorCode=(error as {code?:string}).code;expect(errorCode).toBe('SUPABASE_TIMEOUT');}
     const confirmedOrUnknownMs=performance.now()-at;
     await Promise.all([...pending]);const canonical=await snapshot(db);
     expect(canonical.state_json.auditTrail).toEqual(fixture.auditTrail);expect(canonical.state_json.developmentTaskArchive).toEqual(fixture.developmentTaskArchive);expect(canonical.state_json.rooms).toEqual({r1:'BLOCKED',r2:'UNKNOWN'});expect(canonical.revision).toBe(8);
     const reopened=await getSharedDocumentRaw('house');expect((reopened!.state as any).rooms).toEqual(canonical.state_json.rooms);
     results.push({connection,variant,n:n+1,outcome,errorCode,confirmedOrUnknownMs,wire:wire.slice(wireStart)});
    }
   }
  }
  const after=results.filter(row=>row.variant==='after');expect(after.every(row=>row.outcome==='CONFIRMED')).toBe(true);
  const writeRows=(row:any)=>row.wire.filter((x:any)=>x.path.includes('save_'));
  expect(results.filter(x=>x.variant==='before').every(x=>writeRows(x)[0].requestBytes>15_000_000)).toBe(true);
  expect(after.every(x=>writeRows(x)[0].requestBytes<1_500_000&&writeRows(x)[0].responseBytes<1_500_000)).toBe(true);
  writeFileSync('.isolated/retained-audit-http-measurements.json',JSON.stringify({classification:'OBSERVED local application store→HTTP→retained PostgreSQL contract; synthetic data, native stopwatch; injected bandwidth delay, not Production, Reception UI or real device/Wi-Fi',fixture:{beds:30,auditRows:279,largeAuditRows:35,cases:100},results},null,2));
 }finally{selection.mockRestore();vi.unstubAllEnvs();await Promise.all([...pending]);await new Promise<void>(resolve=>server.close(()=>resolve()));await db.close();}
},180000);
