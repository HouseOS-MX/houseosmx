import {beforeEach,describe,it,expect,vi} from 'vitest';
import {rolePermissions,hasPermission,type AccessProfile} from '@/config/access/permissions';
import {clearanceResult,validateClearance,type ClearanceContext,type ClearanceEvidence} from '@/domain/historical-clearance';
const profile:AccessProfile={id:'test',label:'test',mode:'USER',permissions:['LODGING_INVENTORY_CLEARANCE'],properties:'ALL'};
describe('lodging capability is domain-only',()=>{
 it('defaults only to Owner and GM; leadership needs explicit assignment',()=>{for(const [role,p] of Object.entries(rolePermissions))expect(p.includes('LODGING_INVENTORY_CLEARANCE')).toBe(['Owner','General Manager'].includes(role));});
 it('does not confer money, room, maintenance, or general editing access',()=>{for(const p of ['MONEY_CONTROL','BED_READY_VERIFY','ROOM_STATE_CHANGE','MAINTENANCE_VERIFY','GUEST_CASE_EDIT'] as const)expect(hasPermission(profile,p)).toBe(false);});
 it('requires lodging-specific result and capability',()=>{const c:ClearanceContext={propertyId:'p',sourceRef:'s',requirementId:null,sourceFingerprint:'v',terminal:true,activity:'INACTIVE',activityEvidenceRef:'a',missingVerification:'HISTORICAL_ONLY',standardProtection:'NOT_CURRENT',standardEvidenceRef:'std',requiredDomains:['LODGING_INVENTORY']};const e:ClearanceEvidence={ref:'e',version:'v',propertyId:'p',sourceRef:'s',domain:'LODGING_INVENTORY',result:'NO_CURRENT_LODGING_INVENTORY_OBLIGATION',authoritative:true,current:true};expect(clearanceResult('LODGING_INVENTORY')).toBe(e.result);expect(validateClearance(c,'LODGING_INVENTORY',profile,[e],'Inventory release reviewed')).toBe('LODGING_INVENTORY_CLEARANCE');expect(()=>validateClearance(c,'LODGING_INVENTORY',{...profile,permissions:['GUEST_CASE_EDIT']},[e],'Inventory release reviewed')).toThrow();expect(()=>validateClearance(c,'LODGING_INVENTORY',profile,[{...e,result:'NO_CURRENT_OPERATIONAL_OBLIGATION'}],'Inventory release reviewed')).toThrow();});
});
const mock=vi.hoisted(()=>({get:vi.fn(),requirements:vi.fn(),window:vi.fn(),history:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:mock.get}));
vi.mock('@/server/binding-store',()=>({listRequirements:mock.requirements}));
vi.mock('@/server/cloudbeds-front-desk-source',()=>({getCloudbedsFrontDeskArrivalWindow:mock.window}));
vi.mock('@/server/historical-clearance-store',()=>({readHistoricalClearances:mock.history}));
import {lodgingClearanceAssessment} from '@/server/lodging-clearance';
const user={id:'test',displayName:'Test GM',role:'General Manager',active:true,userCode:'98',createdAt:'2026-09-08T00:00:00Z'};
let row:Record<string,unknown>;
beforeEach(()=>{row={id:'SYNTHETIC',category:'No-show',status:'RESOLVED',time:'03:27 AM',reservationID:'SYNTHETIC-RES',noShow:{inventoryOutcome:'RELEASED',resolutionSubmittedAt:'2026-09-08T00:00:00Z',resolutionSubmittedBy:'Test operator'}};mock.get.mockImplementation(async(s:string)=>({state:s==='house'?{guestCases:[row]}:{standards:[]}}));mock.requirements.mockResolvedValue([]);mock.history.mockResolvedValue({revision:0,attestations:[]});mock.window.mockResolvedValue({arrivals:[{reservationID:'SYNTHETIC-RES',status:'cancelled',checkIn:'2026-09-08',checkOut:'2026-09-09'}]});});
describe('current authoritative cancellation and inventory-release adapter',()=>{
 it('allows lodging-only attestation and preserves all other domains',async()=>{const before=JSON.stringify(row);const a=await lodgingClearanceAssessment('SYNTHETIC',user,profile);expect(a.canAttest).toBe(true);expect(a.evidence).toHaveLength(2);expect(a.context.requiredDomains).toEqual(['LODGING_INVENTORY','MONEY','GUEST_SERVICE']);expect(a.context.requirementId).toBeNull();expect(JSON.stringify(row)).toBe(before);});
 for(const status of ['no_show','checked_in','confirmed','unknown'])it(`does not infer clearance from ${status}`,async()=>{mock.window.mockResolvedValue({arrivals:[{reservationID:'SYNTHETIC-RES',status}]});expect((await lodgingClearanceAssessment('SYNTHETIC',user,profile)).canAttest).toBe(false);});
 it('absence is not evidence',async()=>{mock.window.mockResolvedValue({arrivals:[]});expect((await lodgingClearanceAssessment('SYNTHETIC',user,profile)).canAttest).toBe(false);});
 it('missing recorded release is not evidence',async()=>{delete row.noShow;expect((await lodgingClearanceAssessment('SYNTHETIC',user,profile)).canAttest).toBe(false);});
 it('blocked physical unit remains protected',async()=>{row.blockedUnitIds=['SYNTHETIC-BED'];expect((await lodgingClearanceAssessment('SYNTHETIC',user,profile)).canAttest).toBe(false);});
 it('strict SYSTEM policy still denies',async()=>{mock.requirements.mockResolvedValue([{id:'r',sourceRef:'SYNTHETIC',status:'WAITING_VERIFICATION',policy:{verificationPolicy:'SYSTEM'}}]);expect((await lodgingClearanceAssessment('SYNTHETIC',user,profile)).canAttest).toBe(false);});
 it('changed PMS fact changes optimistic fingerprint',async()=>{const first=await lodgingClearanceAssessment('SYNTHETIC',user,profile);mock.window.mockResolvedValue({arrivals:[{reservationID:'SYNTHETIC-RES',status:'checked_in'}]});expect((await lodgingClearanceAssessment('SYNTHETIC',user,profile)).context.sourceFingerprint).not.toBe(first.context.sourceFingerprint);});
 it('Cloudbeds failure is not downgraded into clearance',async()=>{mock.window.mockRejectedValue(new Error('Cloudbeds unavailable'));await expect(lodgingClearanceAssessment('SYNTHETIC',user,profile)).rejects.toThrow('Cloudbeds unavailable');});
});

