/** Read-only full-population Cleaner Duty report. The authorized redacted
 * export is audit evidence, never imported into an application/test database.
 * Bundle with the project's existing esbuild and run with input/output paths. */
import {readFileSync,writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {buildCloudbedsOperationsQueue} from '../src/server/cloudbeds-operations';
import {requirementCurrentContextFromSources} from '../src/server/current-requirement-demand';
import {auditCurrentRequirements} from '../src/domain/cleaner-duty-audit';
import type {Requirement} from '../src/domain/requirement';

const input=JSON.parse(readFileSync(process.argv[2],'utf8'));
if(input.purpose!=='READ_ONLY_LIFECYCLE_AUDIT_NOT_TEST_FIXTURE')throw new Error('An authorized read-only audit export is required.');
if(input.requirements.length!==Object.values(input.totals).reduce((sum:any,n:any)=>sum+n,0))throw new Error('Cleaner Duty requires a complete full-population export; normal staff reads stay bounded.');
const auditTime=Date.parse(input.capturedAt);
if(!Number.isFinite(auditTime))throw new Error('A valid capture timestamp is required.');
const ActualDate=Date;
globalThis.Date=class extends ActualDate{constructor(value?:string|number){super(value===undefined?auditTime:value);}static now(){return auditTime;}} as typeof Date;
const rows:Requirement[]=input.requirements.map((row:any)=>({...row,observation:'Redacted audit observation',requiredOutcome:'Redacted retained outcome',evidenceIds:Array.from({length:row.evidenceCount||0},(_,i)=>'retained-evidence-'+i)}));
const pms=input.pms;
for(const key of ['arrivals','departures','inHouse'])pms[key]=(pms[key]||[]).map((row:any)=>({...row,guestName:'Redacted'}));
const freshness=input.sourceAgeMs<=30_000?'LIVE':'STALE';
const queue={...buildCloudbedsOperationsQueue(pms,{lateCheckoutState:input.lateCheckout,roomMoves:input.roomMoves||[]}),sourceFreshness:freshness};
const cases=(input.cases||[]).map((row:any)=>({...row,guest:'Redacted',detail:'Redacted',conduct:row.hasConduct?{policyLevel:null}:undefined}));
const context=requirementCurrentContextFromSources({runtime:{operatingDate:input.operatingDate,guestCases:cases,rooms:input.rooms||{},tasks:input.tasks||[]},tools:{standards:input.stayoverStandards||[],maintenanceTickets:input.maintenanceTickets||[]},queue,
 today:{data:pms,sync:{...input.sourceMetadata,freshness}},workState:input.housekeepingWorkState,controls:input.controls,at:input.capturedAt} as any);
const started=performance.now(),report=auditCurrentRequirements(rows,context);
const result={evidence:'RECONSTRUCTED_FROM_OBSERVED_READ_ONLY_SNAPSHOT',capturedAt:input.capturedAt,sourceRevision:input.sourceRevision,houseRevision:input.houseRevision,sourceAgeMs:input.sourceAgeMs,sourceAuthoritative:context.source?.authoritative,sourceComplete:context.source?.complete,classificationMs:performance.now()-started,productionWrites:0,deployments:0,...report};
writeFileSync(process.argv[3],JSON.stringify(result,null,2));
console.log(JSON.stringify({capturedAt:result.capturedAt,totals:result.totals,sourceAgeMs:result.sourceAgeMs,classificationMs:result.classificationMs,bySourceType:result.bySourceType,shadowReview:result.shadowReview,ambiguities:Object.fromEntries(Object.entries(result.ambiguities).map(([key,rows])=>[key,rows.length]))},null,2));
