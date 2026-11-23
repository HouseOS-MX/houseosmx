import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {createHash,randomUUID} from 'node:crypto';
import {attentionSelectionText,type AttentionSelection} from '@/domain/requirement-attention-history';
const ctx=vi.hoisted(()=>({user:null as any,profile:null as any,digest:'',preview:vi.fn(),commit:vi.fn(),read:vi.fn()}));
vi.mock('@/domain/requirement-attention-history',async original=>({...await original<any>(),get ATTENTION_SELECTION_DIGEST(){return ctx.digest;}}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>ctx.user}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>ctx.profile}));
vi.mock('@/server/binding-store',()=>({previewSelectedAttention:ctx.preview,recordSelectedAttention:ctx.commit,readSelectedAttentionReceipt:ctx.read}));
import {GET,POST} from '@/app/api/system/requirement-attention-history/route';
const owner='11111111-1111-4111-8111-111111111111',property='8335835769864192';
const v=(n:number)=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),updatedAt:'2026-11-23T13:00:00.123456Z',rowHash:'b'.repeat(32)});
const selection:AttentionSelection={schemaVersion:1,propertyId:property,reviewedAt:'2026-11-23T14:04:38.283000Z',keepMaintenance:v(64),versions:Array.from({length:51},(_,i)=>v(i+1))};
const url='http://localhost:3000/api/system/requirement-attention-history';
const post=(body:unknown,origin='http://localhost:3000')=>POST(new Request(url,{method:'POST',headers:{origin,host:'localhost:3000'},body:JSON.stringify(body)}));
const command=()=>({operation:'SELECTED_ATTENTION_HISTORY',expectedActorId:owner,requestId:randomUUID(),previewToken:'selected:'+'a'.repeat(32),reason:'Reviewed attention selection only',selection});
beforeEach(()=>{vi.clearAllMocks();ctx.user={id:owner,role:'Owner',active:true,displayName:'Synthetic Owner'};ctx.profile={permissions:'ALL',properties:[property]};ctx.digest=createHash('sha256').update(attentionSelectionText(selection)).digest('hex');ctx.preview.mockResolvedValue({available:true,complete:true,approvedTargets:51,actualRetired:51,alreadyVerifiedSkipped:0,maintenanceKept:1,token:'selected:'+'a'.repeat(32)});ctx.commit.mockImplementation(async(_a,_p,c)=>({requestId:c.requestId,actorUserId:owner,actualRetired:51,maintenanceKept:1,removed:0}));ctx.read.mockResolvedValue({receipt:null});});
afterEach(()=>vi.unstubAllEnvs());
it('previews only the exact manifest with genuine Owner/property authority, then sends one commit',async()=>{
 const response=await post({operation:'PREVIEW_SELECTED_ATTENTION',expectedActorId:owner,selection});expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');expect(ctx.preview).toHaveBeenCalledWith(owner,property,selection);expect(ctx.commit).not.toHaveBeenCalled();
 const c=command();expect((await post(c)).status).toBe(200);expect(ctx.commit).toHaveBeenCalledExactlyOnceWith(owner,property,c);
});
it.each(['Reception','General Manager','Operations Manager','Bar','Cleaning','Volunteer'])('denies %s without any source read or write',async role=>{
 ctx.user.role=role;expect((await post(command())).status).toBe(403);expect((await GET(new Request(url+'?requestId='+randomUUID()))).status).toBe(403);expect(ctx.preview).not.toHaveBeenCalled();expect(ctx.commit).not.toHaveBeenCalled();expect(ctx.read).not.toHaveBeenCalled();
});
it('denies absent, inactive, wrong-property and permission-stripped access',async()=>{
 ctx.user=null;expect((await post(command())).status).toBe(401);ctx.user={id:owner,role:'Owner',active:false};expect((await post(command())).status).toBe(403);ctx.user.active=true;ctx.profile.properties=['other'];expect((await post(command())).status).toBe(403);ctx.profile.properties=[property];ctx.profile.permissions=['TOOLS'];expect((await post(command())).status).toBe(403);expect(ctx.commit).not.toHaveBeenCalled();
});
it('rejects altered manifests, scope fields, account, cross-origin and oversized inputs before any RPC',async()=>{
 const c=command();expect((await post(c,'https://other.invalid')).status).toBe(403);
 expect((await post({...c,selection:{...selection,versions:[...selection.versions.slice(1),v(65)]}})).status).toBe(400);
 expect((await post({...c,all:true})).status).toBe(400);expect((await post({...c,expectedActorId:randomUUID()})).status).toBe(400);expect((await post({...c,reason:'x'.repeat(33000)})).status).toBe(413);expect(ctx.commit).not.toHaveBeenCalled();expect(ctx.preview).not.toHaveBeenCalled();
});
it('keeps errors, conflict and receipt absence truthful without replaying a write',async()=>{
 ctx.commit.mockResolvedValueOnce({conflict:true,error:'Changed versions'});expect((await post(command())).status).toBe(409);
 ctx.commit.mockRejectedValueOnce(Error('Lost response'));expect((await post(command())).status).toBe(503);expect(ctx.commit).toHaveBeenCalledTimes(2);
 const request=randomUUID();const response=await GET(new Request(url+'?requestId='+request));expect(await response.json()).toEqual({ok:true,actorId:owner,receipt:null});expect(ctx.read).toHaveBeenCalledExactlyOnceWith(owner,property,request);expect((await GET(new Request(url+'?requestId='+request+'&requestId='+request))).status).toBe(400);expect((await GET(new Request(url+'?requestId='+request+'&ids=all'))).status).toBe(400);
});
