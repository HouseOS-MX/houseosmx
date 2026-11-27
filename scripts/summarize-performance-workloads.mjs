import {appendFileSync,readFileSync} from 'node:fs';

const flows=[['CLEANING','Cleaning'],['PHOTO','Photos'],['MAINTENANCE','Maintenance']];
const profiles=[['constrained','180 ms / 128 KiB/s',180,131072],['slower','350 ms / 64 KiB/s',350,65536]];
const phases=['OPEN','SAVE','REOPEN'];
const basis='SIMULATED RTT + serialized HTTP body transfer; actual entry-point requests; not live/operator or DB timings';
const rootKeys=['schemaVersion','flow','connection','connectionModel','basis','repeats','phases'];
const metricKeys=['phase','medianModelMs','slowCaseModelMs','maxRequestBytes','maxResponseBytes','maxRequests','maxReads','maxWrites','maxPending'];
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exactKeys=(value,keys)=>record(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const invalid=()=>{throw Error('Invalid modeled workload schema or numeric metrics.');};

function validate(text){
 const rows=text.split(/\r?\n/).filter(line=>line.trim());
 if(rows.length>6)throw Error('Duplicate or unexpected modeled workload entries.');
 const found=new Map();
 for(const line of rows){
  let row;try{row=JSON.parse(line)}catch{invalid()}
  const flow=flows.find(([key])=>key===row?.flow),profile=profiles.find(([key])=>key===row?.connection);
  if(!exactKeys(row,rootKeys)||row.schemaVersion!==1||!flow||!profile||row.basis!==basis||row.repeats!==3||!exactKeys(row.connectionModel,['rttMs','bytesPerSecond'])||row.connectionModel.rttMs!==profile[2]||row.connectionModel.bytesPerSecond!==profile[3]||!Array.isArray(row.phases)||row.phases.length!==3)invalid();
  const key=flow[0]+':'+profile[0];
  if(found.has(key))throw Error('Duplicate modeled workload flow/profile entry.');
  const seen=new Set();
  for(const phase of row.phases){
   if(!exactKeys(phase,metricKeys)||!phases.includes(phase.phase)||seen.has(phase.phase))invalid();
   for(const name of metricKeys.filter(key=>key!=='phase'))if(!integer(phase[name]))invalid();
   if(phase.maxRequests<1||phase.maxRequests!==phase.maxReads+phase.maxWrites||phase.maxPending>phase.maxRequests||phase.medianModelMs>phase.slowCaseModelMs)invalid();
   seen.add(phase.phase);
  }
  found.set(key,row);
 }
 if(found.size!==6)throw Error('Missing modeled workload flow/profile coverage; all six pairs are required.');
 return found;
}

function summary(found){
 const output=[
  '## Controlled client/API workload models',
  '',
  '**SIMULATED — not live, browser, database or staff-device timings.**',
  'Validated: Cleaning, Photos and Maintenance × two fixed connection profiles; three representative-fixture repeats per pair.',
  'Median and slow case are modeled RTT + serialized body transfer. Slow case means the maximum of three repeats, not a production p90.',
  'Brief, Schedule and Staff Overview gates, compiled-browser observations and route JavaScript budgets are separate evidence with different measurement bases.',
  '',
  '| Flow | Modeled connection | Phase | Repeats | Median / slow ms | Request / response body B | Reads / writes | Pending |',
  '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |',
 ];
 const n=value=>value.toLocaleString('en-US');
 for(const [flow,label] of flows)for(const [profile,connection] of profiles){
  const row=found.get(flow+':'+profile);
  for(const phase of phases){
   const metric=row.phases.find(item=>item.phase===phase);
   output.push(`| ${label} | ${connection} | ${phase} | 3 | ${n(metric.medianModelMs)} / ${n(metric.slowCaseModelMs)} | ${n(metric.maxRequestBytes)} / ${n(metric.maxResponseBytes)} | ${n(metric.maxReads)} / ${n(metric.maxWrites)} | ${n(metric.maxPending)} |`);
  }
 }
 output.push('','Counts and bytes are phase maxima. One pending Maintenance role-label read is intentionally held: its queue and normal action must remain usable without it.','');
 return output.join('\n');
}

const input=process.argv[2],destination=process.argv[3]??process.env.GITHUB_STEP_SUMMARY;
let markdown,exitCode=0;
try{
 if(!input||process.argv.length>4)throw Error('A modeled workload JSONL input is required.');
 let raw;try{raw=readFileSync(input,'utf8')}catch{throw Error('Cannot read modeled workload results.');}
 if(Buffer.byteLength(raw)>64*1024)throw Error('Modeled workload input exceeds its bounded size.');
 markdown=summary(validate(raw));
}catch(error){
 exitCode=1;
 // Only script-owned messages enter output; never echo raw fields, lines,
 // filenames, staff labels, source payloads or arbitrary parser/OS errors.
 const message=error instanceof Error?error.message:'Modeled workload validation failed.';
 markdown=`## Controlled client/API workload models\n\n**NOT VALIDATED — incomplete or invalid modeled evidence.**\n\n${message}\n`;
 console.error(message);
}
if(destination){try{appendFileSync(destination,markdown+'\n')}catch{console.error('Cannot write modeled workload run summary.');exitCode=1;}}
console.log(markdown);
process.exitCode=exitCode;
