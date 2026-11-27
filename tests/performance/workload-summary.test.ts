import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {basename,join,resolve,sep} from 'node:path';
import {expect,it} from 'vitest';
const basis='SIMULATED RTT + serialized HTTP body transfer; actual entry-point requests; not live/operator or DB timings';
const fixture=()=>['CLEANING','PHOTO','MAINTENANCE'].flatMap(flow=>[
 {name:'constrained',rttMs:180,bytesPerSecond:131072},{name:'slower',rttMs:350,bytesPerSecond:65536},
].map(connection=>({schemaVersion:1,flow,connection:connection.name,connectionModel:{rttMs:connection.rttMs,bytesPerSecond:connection.bytesPerSecond},basis,repeats:3,phases:['OPEN','SAVE','REOPEN'].map(phase=>({phase,medianModelMs:400,slowCaseModelMs:450,maxRequestBytes:phase==='SAVE'?100:0,maxResponseBytes:200,maxRequests:1,maxReads:phase==='SAVE'?0:1,maxWrites:phase==='SAVE'?1:0,maxPending:0}))})));
const script=resolve('scripts/summarize-performance-workloads.mjs');
function run(rows:unknown[],check:(result:ReturnType<typeof spawnSync>,summary:string)=>void){
 const dir=mkdtempSync(join(tmpdir(),'houseos-workload-summary-'));
 try{
  const input=join(dir,'fixture.jsonl'),output=join(dir,'summary.md');writeFileSync(input,rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
  const result=spawnSync(process.execPath,[script,input,output],{encoding:'utf8'});
  check(result,readFileSync(output,'utf8'));
 }finally{
  if(!resolve(dir).startsWith(resolve(tmpdir())+sep)||!basename(dir).startsWith('houseos-workload-summary-'))throw Error('Unexpected summary fixture cleanup target');
  rmSync(dir,{recursive:true,force:true});
 }
}
it('CLI renders all six pairs and eighteen fixed-field phase rows with the simulated qualification',()=>{
 run(fixture(),(result,summary)=>{expect(result.status).toBe(0);expect(summary).toContain('SIMULATED');expect(summary).toContain('not a production p90');expect(summary.match(/^\| (Cleaning|Photos|Maintenance) \|/gm)).toHaveLength(18);expect(summary).toContain('Brief, Schedule and Staff Overview');expect(summary).not.toContain('NOT VALIDATED')});
});
it('CLI rejects a missing pair and never presents a partial set as validated',()=>{
 run(fixture().slice(1),(result,summary)=>{expect(result.status).toBe(1);expect(summary).toContain('NOT VALIDATED');expect(summary).toContain('Missing modeled workload');expect(summary).not.toContain('| Cleaning |')});
});
it('CLI rejects a duplicate even when the input still has exactly six rows',()=>{
 const rows=fixture();rows[5]=rows[0];run(rows,(result,summary)=>{expect(result.status).toBe(1);expect(summary).toContain('Duplicate modeled workload');expect(summary).toContain('NOT VALIDATED')});
});
it('CLI rejects unexpected private text and invalid numbers without echoing input',()=>{
 const rows=fixture();Object.assign(rows[0],{unexpected:'PRIVATE_FIXTURE_TEXT'});rows[0].phases[0].maxResponseBytes=-1;
 run(rows,(result,summary)=>{expect(result.status).toBe(1);expect(summary).toContain('NOT VALIDATED');expect(summary).not.toContain('PRIVATE_FIXTURE_TEXT');expect(result.stderr).not.toContain('PRIVATE_FIXTURE_TEXT')});
});
