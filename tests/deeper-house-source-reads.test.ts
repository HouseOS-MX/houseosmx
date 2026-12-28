import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import {getDeeperHouseRiskCount,getDeeperHouseReadModel} from '@/server/deeper-house';
import {currentDemandHouseFields,currentDemandToolsFields} from '@/server/operational-read-projections';

const fixture=vi.hoisted(()=>({pmsAvailable:true,rows:[] as Requirement[]}));
const date='2026-12-03',at=date+'T18:00:00.000Z',propertyId='8335835769864192';
vi.mock('@/server/binding-store',()=>({
  listAllRequirements:async()=>fixture.rows,
  listRequirements:async()=>fixture.rows,
  listOperationalEvents:async()=>[],
  readCommissioningBaselineProof:async()=>({schemaVersion:1,propertyId,proofs:[]}),
}));
vi.mock('@/server/requirement-lifecycle-store',()=>({listRequirementLifecycleControls:async()=>({})}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>fixture.pmsAvailable?{date,asOf:at,sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[],arrivalReadiness:[]}:null}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>fixture.pmsAvailable?{data:{ok:true,date,asOf:at,property:{id:propertyId},counts:{housekeepingAvailable:true},housekeeping:[],inHouse:[]},sync:{syncedAt:at,freshness:'LIVE'}}:null}));

const row:Requirement={id:'req-late',key:'req-late',propertyId,source:'GUEST',sourceRef:'guest-late',guestCaseId:'guest-late',subjectType:'GUEST_CASE',subjectId:'guest-late',observation:'Synthetic late checkout',requiredOutcome:'Verify the guest outcome',ownerFunction:'Reception',assignedPersonId:'person-1',priority:'HIGH',status:'WAITING_VERIFICATION',policy:{source:'SOURCE_TRUTH',evidencePolicy:[],verificationPolicy:'INDEPENDENT',independentVerification:true,deadlinePolicy:'NONE',escalationPolicy:[]},evidenceIds:[],createdAt:at,updatedAt:at};
function documents(){
  const person={id:'person-1',name:'Synthetic receptionist',active:true,functions:['Reception'],primaryFunction:'Reception'};
  const guest={id:'guest-late',category:'Late checkout',guest:'Synthetic guest',status:'RESOLVED',reservationID:'R-fixture'};
  const task={id:'task-1',requirementId:row.id,status:'VERIFIED',checklistItemId:'fd-late-01',evidence:['proof-1']};
  return {
    house:{operatingDate:date,rooms:{},
      guestCases:[guest,...Array.from({length:314},(_,i)=>({...guest,id:'past-'+i,guest:'Synthetic prior case '+i,reservationID:'fixture-'+i}))],
      tasks:[task,...Array.from({length:80},(_,i)=>({...task,id:'past-task-'+i,requirementId:'past-req-'+i}))],auditTrail:[{detail:'x'.repeat(1_000_000)}]},
    tools:{people:[person,...Array.from({length:59},(_,i)=>({...person,id:'staff-'+i,name:'Synthetic staff '+i}))],standards:[],maintenanceTickets:[],
      scheduleAssignments:Array.from({length:150},(_,i)=>({id:'shift-'+i,personId:'staff-'+(i%59),function:'Reception',date,status:'PUBLISHED',start:'08:00',end:'16:00'})),eventPlans:[{detail:'y'.repeat(500_000)}]},
  };
}
type Scope='house'|'tools';
let docs:ReturnType<typeof documents>;
let failing:Scope|null,missing:Scope|null;
let calls:{scope:Scope;fields:string[];bytes:number}[];
beforeEach(()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date(at));
  vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
  docs=documents();calls=[];missing=null;failing=null;fixture.rows=[row];fixture.pmsAvailable=true;
  vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
    expect(init?.method??'GET').toBe('GET');
    const url=new URL(input),fullHouse=url.pathname.endsWith('/houseos_get_operational_house');
    expect(fullHouse||url.pathname.endsWith('/houseos_shared_documents')).toBe(true);
    const scope=fullHouse?'house':url.searchParams.get('scope')?.slice(3);
    if(scope==='guest-moments')return Response.json([{scope,revision:1,updated_at:at,updated_by:'Synthetic',state_json:{
      moment:{key:'moment',kind:'BIRTHDAY',reservationID:'stay',executionRequirementId:'parent',birthdayDate:'2026-12-02',
       decision:{plan:'Plan',decidedAt:'2026-12-02T18:00:00Z',work:[{function:'Bar',outcome:'Prepare cake'}]}}
    }}]);
    if(scope!=='house'&&scope!=='tools')return Response.json([]);
    const select=url.searchParams.get('select')??'*',state:Record<string,unknown>=docs[scope];
    const fields=select==='*'?['*']:select.split(',').filter(s=>s.includes('state_json->')).map(s=>s.split('->')[1]);
    if(failing===scope){calls.push({scope,fields,bytes:0});return Response.json({message:'Synthetic read failed'},{status:400});}
    const record:Record<string,unknown>={scope,revision:7,updated_at:at,updated_by:'Synthetic'};
    if(select==='*')record.state_json=state;
    else fields.forEach((field,index)=>{record['field'+index]=state[field]??null;});
    const data=missing===scope?(fullHouse?null:[]):fullHouse?{scope,revision:7,state,updatedAt:at,updatedBy:'Synthetic'}:[record];
    const body=JSON.stringify(data);calls.push({scope,fields,bytes:Buffer.byteLength(body)});
    return new Response(body,{status:200,headers:{'content-type':'application/json'}});
  }));
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();});

describe('Deeper House shared source reads',()=>{
  it('uses each existing projection once and preserves the linked guest, owner and verified evidence',async()=>{
    const model=await getDeeperHouseReadModel();
    expect(model.currentRelevance.status).toBe('ESTABLISHED');
    expect(model.guestConsequenceVerification.items).toMatchObject([{requirementId:row.id,guestCaseId:'guest-late',ownerName:'Synthetic receptionist',reservationID:'R-fixture',consequences:[{state:'VERIFIED',evidenceIds:['proof-1']}]}]);
    const bytes=calls.reduce((sum,c)=>sum+c.bytes,0);
    console.info('DEEPER_HOUSE_SHARED_SOURCES',JSON.stringify({requests:calls.length,bytes,scopeFields:calls.map(c=>[c.scope,c.fields])}));
    expect(calls.map(c=>[c.scope,c.fields])).toEqual([['house',currentDemandHouseFields],['tools',currentDemandToolsFields]]);
    expect(bytes).toBeLessThan(110_000);
    docs.tools.people[0].name='Updated synthetic owner';
    const next=await getDeeperHouseReadModel();
    expect(next.guestConsequenceVerification.items[0].ownerName).toBe('Updated synthetic owner');
    expect(calls).toHaveLength(4);
  });
  it.each(['house','tools'] as const)('propagates %s read failures without substituting a cached or full record',async(scope)=>{
    await getDeeperHouseReadModel();calls=[];failing=scope;
    await expect(getDeeperHouseReadModel()).rejects.toThrow();
    expect(calls.some(c=>c.fields.includes('*'))).toBe(false);
    expect(calls.filter(c=>c.scope===scope)).toHaveLength(1);
  });
  it('preserves incomplete source, missing House and absent owner semantics',async()=>{
    fixture.pmsAvailable=false;missing='tools';
    const incomplete=await getDeeperHouseReadModel();
    expect(incomplete.currentRelevance.status).toBe('INCOMPLETE');
    expect(incomplete.guestConsequenceVerification.items[0].ownerName).toBe('person-1');
    missing='house';
    const absent=await getDeeperHouseReadModel();
    expect(absent.guestConsequenceVerification.items).toEqual([]);
    expect(absent.currentRelevance.status).toBe('INCOMPLETE');
  });
  it('keeps the existing operating-day barrier for an ahead-of-date House',async()=>{
    docs.house.operatingDate='2026-12-04';
    await expect(getDeeperHouseReadModel()).rejects.toThrow(/ahead/);
    expect(calls.filter(c=>c.scope==='house').map(c=>c.fields)).toEqual([currentDemandHouseFields,['*']]);
  });
});

it('loads the occasion when only a department child remains and keeps the full and compact alerts in sync',async()=>{
 fixture.rows=[{...row,guestCaseId:undefined,assignedPersonId:undefined,status:'OPEN',ownerFunction:'Bar',subjectType:'RESERVATION',
  subjectId:'stay',sourceRef:'guest-moment-work:moment:2026-12-02T18:00:00Z:Bar',id:'department',
  policy:{...row.policy,verificationPolicy:'SELF',independentVerification:false}}];
 const model=await getDeeperHouseReadModel();
 expect(model.review.pastWork.map(p=>p.row.requirementId)).toEqual(['department']);
 expect(model.attentionSummary).toEqual({needsAttention:0,atRisk:0});
 expect(await getDeeperHouseRiskCount()).toMatchObject({atRisk:0});
});
