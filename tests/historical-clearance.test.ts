import {describe,it,expect,vi,beforeEach} from 'vitest';
import {validateClearance,historicalClearanceProjection,type ClearanceContext,type ClearanceEvidence,type HistoricalClearanceAttestation} from '@/domain/historical-clearance';
import type {AccessProfile} from '@/config/access/permissions';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
const context=():ClearanceContext=>({propertyId:'SYNTHETIC-PROPERTY',sourceRef:'SYNTHETIC-SOURCE',requirementId:null,sourceFingerprint:'source-v1',terminal:true,activity:'INACTIVE',activityEvidenceRef:'stay:v2',missingVerification:'HISTORICAL_ONLY',standardProtection:'NOT_CURRENT',standardEvidenceRef:'standard:v3',requiredDomains:['GUEST_SERVICE']});
const profile:AccessProfile={id:'synthetic',label:'synthetic',mode:'USER',properties:['SYNTHETIC-PROPERTY'],permissions:['GUEST_CASE_CLOSE']};
const evidence=():ClearanceEvidence=>({ref:'domain:proof',version:'v1',propertyId:'SYNTHETIC-PROPERTY',sourceRef:'SYNTHETIC-SOURCE',domain:'GUEST_SERVICE',result:'NO_CURRENT_OPERATIONAL_OBLIGATION',authoritative:true,current:true});
const attestation=():HistoricalClearanceAttestation=>({...context(),id:'attestation',domain:'GUEST_SERVICE',result:'NO_CURRENT_OPERATIONAL_OBLIGATION',actorId:'synthetic',capability:'GUEST_CASE_CLOSE',at:'2026-09-08T06:00:00Z',reason:'Current domain evidence reviewed',evidence:[evidence()],activityEvidenceRef:'stay:v2',standardEvidenceRef:'standard:v3'});
describe('domain-authorized clearance is not verification',()=>{
 it('does not expose the private ledger through generic shared state',()=>expect(isAllowedSharedScope('historical-clearance:synthetic')).toBe(false));
 it('requires domain capability and property',()=>{expect(validateClearance(context(),'GUEST_SERVICE',profile,[evidence()],'Current domain evidence reviewed')).toBe('GUEST_CASE_CLOSE');for(const p of [{...profile,permissions:['FRONT_DESK_VERIFY']},{...profile,properties:['other']}] as AccessProfile[])expect(()=>validateClearance(context(),'GUEST_SERVICE',p,[evidence()],'Current domain evidence reviewed')).toThrow('authority');});
 it('guest clearance cannot clear money even for a requester',()=>expect(()=>validateClearance({...context(),requiredDomains:['MONEY']},'MONEY',{...profile,permissions:['GUEST_CASE_CLOSE','PAYMENT_REQUEST_CREATE']},[{...evidence(),domain:'MONEY'}],'Current domain evidence reviewed')).toThrow('authority'));
 for(const domain of ['SAFETY','SECURITY','LEGAL','DAMAGE'] as const)it(`no invented authority for ${domain}, even full access`,()=>expect(()=>validateClearance({...context(),requiredDomains:[domain]},domain,{...profile,permissions:'ALL'},[{...evidence(),domain}],'Current domain evidence reviewed')).toThrow('authority'));
 for(const patch of [{terminal:false},{activity:'ACTIVE'},{activity:'UNKNOWN'},{activityEvidenceRef:null},{missingVerification:'CURRENT'},{standardProtection:'CURRENT'},{standardEvidenceRef:null}] as Partial<ClearanceContext>[])it('rejects incomplete or current protected conditions '+JSON.stringify(patch),()=>expect(()=>validateClearance({...context(),...patch},'GUEST_SERVICE',profile,[evidence()],'Current domain evidence reviewed')).toThrow());
 it('rejects missing evidence',()=>expect(()=>validateClearance(context(),'GUEST_SERVICE',profile,[],'Current domain evidence reviewed')).toThrow('evidence'));
 for(const patch of [{propertyId:'other'},{sourceRef:'other'},{domain:'MONEY'},{version:''},{authoritative:false},{current:false}] as Partial<ClearanceEvidence>[])it('rejects invalid evidence '+JSON.stringify(patch),()=>expect(()=>validateClearance(context(),'GUEST_SERVICE',profile,[{...evidence(),...patch}],'Current domain evidence reviewed')).toThrow('evidence'));
 it('clears only projection, preserving missing verification and original input',()=>{const c=context(),a=attestation(),before=JSON.stringify([c,a]);const p=historicalClearanceProjection(c,[a],[evidence()]);expect(p.cleared).toBe(true);expect(p.label).toBe('LEGACY · UNVERIFIED · CURRENT OBLIGATION CLEARED');expect(p).not.toHaveProperty('status');expect(JSON.stringify([c,a])).toBe(before);});
 it('requires all domains rather than one attestation',()=>expect(historicalClearanceProjection({...context(),requiredDomains:['GUEST_SERVICE','MONEY']},[attestation()],[evidence()]).cleared).toBe(false));
 it('new current evidence or source state invalidates exclusion without deleting attestation',()=>{for(const c of [{...context(),sourceFingerprint:'changed'},{...context(),activity:'ACTIVE' as const}])expect(historicalClearanceProjection(c,[attestation()],[evidence()]).cleared).toBe(false);expect(historicalClearanceProjection(context(),[attestation()],[{...evidence(),version:'v2'}]).cleared).toBe(false);});
});

const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:mocks.get,saveSharedDocument:mocks.save}));
import {appendHistoricalClearance} from '@/server/historical-clearance-store';
const input=()=>({propertyId:'SYNTHETIC-PROPERTY',sourceRef:'SYNTHETIC-SOURCE',domain:'GUEST_SERVICE' as const,actorId:'synthetic',profile,reason:'Current domain evidence reviewed',expectedRevision:0,expectedSourceFingerprint:'source-v1',evidenceRefs:['domain:proof']});
const resolve=async()=>({context:context(),evidence:[evidence()]});
describe('private append-only clearance ledger',()=>{
 beforeEach(()=>{mocks.get.mockReset().mockResolvedValue(null);mocks.save.mockReset().mockResolvedValue({ok:true,document:{revision:1}});});
 it('writes separate complete audit record without fabricating a source-only Requirement',async()=>{const r=await appendHistoricalClearance(input(),resolve);expect(r.attestation.requirementId).toBeNull();expect(r.attestation.capability).toBe('GUEST_CASE_CLOSE');expect(r.attestation.actorId).toBe('synthetic');expect(r.attestation.result).toBe('NO_CURRENT_OPERATIONAL_OBLIGATION');expect(mocks.save).toHaveBeenCalledTimes(1);expect(mocks.save.mock.calls[0][0]).toMatch(/^historical-clearance:/);});
 it('preserves prior audit entries exactly',async()=>{const a=attestation();mocks.get.mockResolvedValue({revision:1,state:{version:1,attestations:[a]}});await appendHistoricalClearance({...input(),expectedRevision:1},resolve);expect(mocks.save.mock.calls[0][1].attestations[0]).toEqual(a);});
 it('replays the original attestation after a lost response and rejects changed rationale under that submission',async()=>{
  const request={...input(),requestId:'bf9f7076-5f5a-4cb7-b4b2-14cefd718dec'};
  const first=await appendHistoricalClearance(request,resolve);
  mocks.get.mockResolvedValue({revision:2,state:{version:1,attestations:[first.attestation,attestation()]}});
  const replay=await appendHistoricalClearance(request,resolve);
  expect(replay.attestation).toEqual(first.attestation);expect(mocks.save).toHaveBeenCalledTimes(1);
  await expect(appendHistoricalClearance({...request,reason:'Different decision after release'},resolve)).rejects.toThrow('different attestation');
 });
 it('stale revision creates no duplicate on retry',async()=>{mocks.get.mockResolvedValue({revision:1,state:{version:1,attestations:[attestation()]}});await expect(appendHistoricalClearance(input(),resolve)).rejects.toThrow('history changed');expect(mocks.save).not.toHaveBeenCalled();});
 it('denial never writes',async()=>{await expect(appendHistoricalClearance({...input(),profile:{...profile,permissions:[]}},resolve)).rejects.toThrow();expect(mocks.save).not.toHaveBeenCalled();});
 it('unresolved evidence never writes',async()=>{await expect(appendHistoricalClearance(input(),async()=>({context:context(),evidence:[]}))).rejects.toThrow('resolve');expect(mocks.save).not.toHaveBeenCalled();});
 it('changed source never writes',async()=>{await expect(appendHistoricalClearance({...input(),expectedSourceFingerprint:'old'},resolve)).rejects.toThrow('Source changed');expect(mocks.save).not.toHaveBeenCalled();});
 it('concurrent CAS denial is failure, not local success',async()=>{mocks.save.mockResolvedValue({ok:false});await expect(appendHistoricalClearance(input(),resolve)).rejects.toThrow('concurrently');});
 it('storage failure remains failure',async()=>{mocks.save.mockRejectedValue(new Error('storage unavailable'));await expect(appendHistoricalClearance(input(),resolve)).rejects.toThrow('storage unavailable');});
});

