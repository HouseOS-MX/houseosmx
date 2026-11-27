import {setImmediate as nextTurn} from 'node:timers/promises';
import {appendFileSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';

export type PerformanceFlow='BRIEF'|'SCHEDULE'|'CLEANING'|'PHOTO'|'MAINTENANCE'|'STAFF_OVERVIEW';
export type Phase='OPEN'|'SAVE'|'CHECK'|'REOPEN';
export type Connection={name:'constrained'|'slower';rttMs:number;bytesPerSecond:number};
export const constrainedConnections:Connection[]=[
 {name:'constrained',rttMs:180,bytesPerSecond:128*1024},
 {name:'slower',rttMs:350,bytesPerSecond:64*1024},
];
type Reply={response:Response;hold?:boolean;loseReply?:boolean};
type RequestRow={path:string;method:string;requestBytes:number;responseBytes:number;status:number;completed:boolean;cancelled:boolean};
type Waiting={row:RequestRow;due:number;hold:boolean;settle:()=>void};
export type Measurement={phase:Phase;modelMs:number;requests:number;reads:number;writes:number;requestBytes:number;responseBytes:number;pending:number};
export type Budget=Partial<Omit<Measurement,'phase'|'modelMs'>>;

/** Test-only connection. The application calls its real fetch entry points.
 * Bodies are serialized, measured and held until explicitly delivered. Virtual
 * RTT/body-transfer costs are reproducible; they are NOT measured CPU, database,
 * browser paint, image downloads, Wi-Fi performance or a production SLA. */
export class WorkloadConnection{
 now=0;
 readonly rows:RequestRow[]=[];
 private waiting:Waiting[]=[];
 constructor(readonly profile:Connection,private route:(path:string,init?:RequestInit)=>Reply|Promise<Reply>){}
 fetch=async(input:RequestInfo|URL,init?:RequestInit):Promise<Response>=>{
  const url=new URL(String(input),'https://isolated.invalid');
  if(url.origin!=='https://isolated.invalid')throw Error('Performance fixture attempted an external request');
  const method=init?.method??'GET';
  const requestBytes=init?.body?new Uint8Array(await new Request(url,{...init,method}).arrayBuffer()).byteLength:0;
  const {response,hold=false,loseReply=false}=await this.route(url.pathname+url.search,init);
  const body=await response.arrayBuffer();
  const row:RequestRow={path:url.pathname,method,requestBytes,responseBytes:loseReply?0:body.byteLength,status:response.status,completed:false,cancelled:false};
  this.rows.push(row);
  return new Promise((resolve,reject)=>{
   const cancel=()=>{row.cancelled=true;reject(new Error('Synthetic request aborted'))};
   if(init?.signal?.aborted){cancel();return}
   init?.signal?.addEventListener('abort',cancel,{once:true});
   this.waiting.push({row,hold,due:this.now+this.profile.rttMs+Math.ceil(1000*(requestBytes+row.responseBytes)/this.profile.bytesPerSecond),settle:()=>{
    row.completed=true;init?.signal?.removeEventListener('abort',cancel);
    if(loseReply)reject(new TypeError('Synthetic lost response'));
    else resolve(new Response(body,{status:response.status,headers:response.headers}));
   }});
  });
 };
 mark(){return{index:this.rows.length,at:this.now}}
 measure(phase:Phase,start:ReturnType<WorkloadConnection['mark']>):Measurement{
  const rows=this.rows.slice(start.index),reads=rows.filter(row=>row.method==='GET').length;
  return {phase,modelMs:this.now-start.at,requests:rows.length,reads,writes:rows.length-reads,
   requestBytes:rows.reduce((sum,row)=>sum+row.requestBytes,0),responseBytes:rows.filter(row=>row.completed).reduce((sum,row)=>sum+row.responseBytes,0),pending:rows.filter(row=>!row.completed&&!row.cancelled).length};
 }
 /** No fixed sleeps or wall-clock pass threshold: make one explicit delivery,
  * let React/response microtasks settle, and inspect the actual rendered result. */
 async drive(assertion:()=>void,flush:()=>Promise<unknown>){
  let failure:unknown;
  for(let turn=0;turn<120;turn++){
   await flush();
   try{assertion();return}catch(error){failure=error}
   const next=this.waiting.filter(row=>!row.hold&&!row.row.completed&&!row.row.cancelled).sort((a,b)=>a.due-b.due)[0];
   if(next){this.now=Math.max(this.now,next.due);await flushDelivery(next.settle,flush)}else await nextTurn();
  }
  throw failure??Error('No usable result before the fixture delivery bound');
 }
}
async function flushDelivery(deliver:()=>void,flush:()=>Promise<unknown>){deliver();await flush()}

/** Hard gates only on reproducible work, never runner-dependent wall time. */
export function enforceBudget(measured:Measurement,budget:Budget){
 for(const [key,maximum] of Object.entries(budget)){
  const actual=measured[key as keyof Budget];
  if(!Number.isSafeInteger(actual)||actual<0||!Number.isSafeInteger(maximum)||maximum<0)throw Error(`Invalid ${measured.phase} ${key} budget or measurement`);
  if(actual>maximum)throw Error(`${measured.phase} ${key}: ${actual} exceeds ${maximum}`);
 }
}
export function summarizeWorkload(flow:PerformanceFlow,connection:Connection,samples:Measurement[][]){
 const phases=[...new Set(samples.flat().map(row=>row.phase))];
 const result={schemaVersion:1,flow,connection:connection.name,connectionModel:{rttMs:connection.rttMs,bytesPerSecond:connection.bytesPerSecond},basis:'SIMULATED RTT + serialized HTTP body transfer; actual entry-point requests; not live/operator or DB timings',repeats:samples.length,
  phases:phases.map(phase=>{
   const rows=samples.flat().filter(row=>row.phase===phase),times=rows.map(row=>row.modelMs).sort((a,b)=>a-b);
   return {phase,medianModelMs:times[Math.floor(times.length/2)],slowCaseModelMs:times.at(-1),maxRequestBytes:Math.max(...rows.map(row=>row.requestBytes)),maxResponseBytes:Math.max(...rows.map(row=>row.responseBytes)),maxRequests:Math.max(...rows.map(row=>row.requests)),maxWrites:Math.max(...rows.map(row=>row.writes)),maxReads:Math.max(...rows.map(row=>row.reads)),maxPending:Math.max(...rows.map(row=>row.pending))};
  })};
 const line=JSON.stringify(result);
 console.info('HOUSEOS_WORKLOAD '+line);
 // Opt-in, numeric CI artifact only. One complete JSON line per flow/profile;
 // the CI owner can render these beside bundle sizes in GITHUB_STEP_SUMMARY.
 if(process.env.HOUSEOS_PERF_RESULTS){mkdirSync(dirname(process.env.HOUSEOS_PERF_RESULTS),{recursive:true});appendFileSync(process.env.HOUSEOS_PERF_RESULTS,line+'\n');}
 return result;
}
