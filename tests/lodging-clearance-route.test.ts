import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({session:vi.fn(),profile:vi.fn(),append:vi.fn(),assessment:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:m.session}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:m.profile}));
vi.mock('@/server/historical-clearance-store',()=>({appendHistoricalClearance:m.append}));
vi.mock('@/server/lodging-clearance',()=>({clearanceProperty:'SYNTHETIC',lodgingClearanceAssessment:m.assessment}));
import {POST,GET} from '@/app/api/historical-clearance/route';
const body=()=>({sourceRef:'SYNTHETIC-SOURCE',domain:'LODGING_INVENTORY',reason:'Current inventory evidence reviewed',expectedRevision:0,expectedSourceFingerprint:'v1',evidenceRefs:['canonical:evidence']});
const req=(b=body())=>new Request('https://isolated.invalid/api/historical-clearance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
beforeEach(()=>{vi.clearAllMocks();m.session.mockResolvedValue({id:'synthetic',role:'General Manager'});m.profile.mockResolvedValue({id:'synthetic',permissions:['LODGING_INVENTORY_CLEARANCE','FRONT_DESK_VIEW'],properties:['SYNTHETIC']});m.append.mockResolvedValue({revision:1,attestation:{result:'NO_CURRENT_LODGING_INVENTORY_OBLIGATION'}});m.assessment.mockResolvedValue({canAttest:true,warnings:[]});});
it('anonymous cannot attest',async()=>{m.session.mockResolvedValue(null);expect((await POST(req())).status).toBe(401);expect(m.append).not.toHaveBeenCalled();});
it('general editing cannot attest',async()=>{m.profile.mockResolvedValue({permissions:['GUEST_CASE_EDIT'],properties:['SYNTHETIC']});expect((await POST(req())).status).toBe(403);expect(m.append).not.toHaveBeenCalled();});
it('other property cannot attest',async()=>{m.profile.mockResolvedValue({permissions:['LODGING_INVENTORY_CLEARANCE'],properties:['OTHER']});expect((await POST(req())).status).toBe(403);expect(m.append).not.toHaveBeenCalled();});
it('lodging route cannot attest money',async()=>{expect((await POST(req({...body(),domain:'MONEY'}))).status).toBe(400);expect(m.append).not.toHaveBeenCalled();});
it('authorized action records only lodging result',async()=>{const r=await POST(req());expect(r.status).toBe(200);expect(m.append.mock.calls[0][0]).toMatchObject({actorId:'synthetic',domain:'LODGING_INVENTORY',propertyId:'SYNTHETIC'});});
it('viewer can inspect evidence without write authority',async()=>{m.profile.mockResolvedValue({permissions:['FRONT_DESK_VIEW'],properties:['SYNTHETIC']});expect((await GET(new Request('https://isolated.invalid/api/historical-clearance?sourceRef=SYNTHETIC'))).status).toBe(200);expect((await POST(req())).status).toBe(403);});
it('storage failures remain failure',async()=>{m.append.mockRejectedValue(new Error('storage unavailable'));expect((await POST(req())).status).toBe(503);});

