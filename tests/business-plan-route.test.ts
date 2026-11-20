import {beforeEach,expect,it,vi} from 'vitest';
import {BUSINESS_PLAN_PROPERTY} from '@/domain/business-plan';
const f=vi.hoisted(()=>({access:{} as any,read:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:async()=>f.access}));
vi.mock('@/server/business-plan-snapshot',()=>({readBusinessPlanSnapshot:()=>f.read()}));
import {GET} from '@/app/api/operations/business-plan/route';
beforeEach(()=>{vi.clearAllMocks();f.access={user:{id:'synthetic-owner',role:'Owner',active:true},profile:{id:'synthetic',permissions:['HOUSE_OVERVIEW_VIEW'],properties:[BUSINESS_PLAN_PROPERTY]}};f.read.mockReturnValue({snapshotId:'synthetic-confidential'});});
it('returns the saved snapshot to an authorized property Owner with no-store headers',async()=>{const r=await GET();expect(r.status).toBe(200);expect(r.headers.get('cache-control')).toBe('private, no-store');expect((await r.json()).snapshot.snapshotId).toBe('synthetic-confidential');expect(f.read).toHaveBeenCalledTimes(1);});
it.each([401,403,503])('preserves authorization failure %s without reading plan content',async code=>{f.access={response:Response.json({ok:false},{status:code})};expect((await GET()).status).toBe(code);expect(f.read).not.toHaveBeenCalled();});
it.each(['General Manager','Reception','Bar','Volunteer'])('denies %s even with every permission',async role=>{f.access.user.role=role;f.access.profile.permissions='ALL';const r=await GET();expect(r.status).toBe(403);expect(JSON.stringify(await r.json())).not.toContain('synthetic-confidential');expect(f.read).not.toHaveBeenCalled();});
it.each(['property','inactive','permission'])('denies invalid %s context before reading the import',async scenario=>{if(scenario==='property')f.access.profile.properties=['other'];if(scenario==='inactive')f.access.user.active=false;if(scenario==='permission')f.access.profile.permissions=[];expect((await GET()).status).toBe(403);expect(f.read).not.toHaveBeenCalled();});
it('fails closed if the import cannot be read',async()=>{f.read.mockImplementation(()=>{throw new Error('synthetic')});const r=await GET();expect(r.status).toBe(503);expect((await r.json()).error).toContain('no progress');});

