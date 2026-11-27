import {expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({doc:null as any}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>m.doc}));
vi.mock('@/server/audit-ledger',()=>({appendAuditLedger:vi.fn()}));
vi.mock('@/server/data-access',()=>({cloudbedsWorkReadPermissions:['HOUSEKEEPING_VIEW','FRONT_DESK_VIEW'],authorizeDataAccess:async()=>({user:{id:'synthetic-cleaner'},profile:{permissions:['HOUSEKEEPING_VIEW'],properties:['8335835769864192']}}),unavailableDataResponse:(r:Response)=>r}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>({ok:true,date:'2026-11-12',asOf:'2026-11-12T16:00:00Z',property:{id:'8335835769864192'},turnover:[],arrivalReadiness:[]})}));
vi.mock('@/server/current-physical-blocks',()=>({currentPhysicalBlocks:async()=>({status:'CURRENT',unitIds:['123-3']})}));
vi.mock('@/server/turnover-three-s',()=>({turnoverThreeSActivated:async()=>false}));
import {readOperatingMode} from '@/server/operating-mode';
import {GET} from '@/app/api/integrations/cloudbeds/operations/route';
it('does not authorize the normalized DEVELOPMENT fallback or discard a raw go-live marker',async()=>{
 for(const state of [undefined,{}, {propertyId:'8335835769864192',mode:'UNKNOWN',history:[]},{propertyId:'8335835769864192',mode:'DEVELOPMENT',goLiveAt:'2026-11-11T12:00:00Z',history:[]}]){m.doc=state?{revision:1,state}:null;expect((await readOperatingMode()).prelaunchCalendarAdmission).toBe(false);}
 m.doc={revision:1,state:{propertyId:'8335835769864192',mode:'DEVELOPMENT',history:[]}};expect((await readOperatingMode()).prelaunchCalendarAdmission).toBe(true);
});
it.each([true,false])('retains physical-block projection alongside the independently governed prelaunch flag %s',async approved=>{
 m.doc=approved?{revision:1,state:{propertyId:'8335835769864192',mode:'DEVELOPMENT',history:[]}}:null;
 const response=await GET(new Request('https://isolated.invalid/api/integrations/cloudbeds/operations')),body=await response.json();expect(response.status).toBe(200);expect(body).toMatchObject({prelaunchCalendarAdmission:approved,physicalBlocks:{status:'CURRENT',unitIds:['123-3']}});
 expect(JSON.stringify(body)).not.toMatch(/guestCases|actorId|caseSafetyKey/);
});
