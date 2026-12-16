import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {randomUUID,randomBytes} from 'node:crypto';
import {POST} from '@/app/api/auth/users/route';
const f=vi.hoisted(()=>({role:'Owner',stage:vi.fn(),send:vi.fn(),assign:vi.fn(),audit:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'fixture'})})}));
vi.mock('@/server/house-store',()=>({
 sessionUser:async()=>({id:'actor',role:f.role,active:true,userCode:'01',displayName:'Fixture'}),
 getSharedDocument:async()=>({state:{}}),listAllUsers:async()=>[],
 stageOwnerInvitation:f.stage,finishOwnerInvitation:f.send,updateUserProfile:vi.fn()
}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:'ALL',properties:'ALL'}),userHasPermissionResolved:async()=>true}));
vi.mock('@/server/identity-audit',()=>({identityAuditFields:async()=>({})}));
vi.mock('@/server/person-model',()=>({listCanonicalPeople:async()=>[]}));
vi.mock('@/server/access-assignments',()=>({setUserAccessAssignment:f.assign}));
vi.mock('@/server/audit-ledger',()=>({appendAuditLedger:f.audit}));
const origin='https://house.test';
function invite(fields={},sender=origin){
 return POST(new Request(origin+'/api/auth/users',{method:'POST',headers:{origin:sender,'content-type':'application/json'},
 body:JSON.stringify({inviteOwner:true,expectedRecipient:'owner@example.invalid',role:'Owner',displayName:'Owner 1',...fields})}));
}
beforeEach(()=>{
 vi.clearAllMocks();f.role='Owner';
 vi.stubEnv('HOUSEOS_OWNER_EMAIL','owner@example.invalid');vi.stubEnv('HOUSEOS_OWNER_EMAIL_ID',randomUUID());
 vi.stubEnv('HOUSEOS_OWNER_LINK_KEY',randomBytes(32).toString('hex'));vi.stubEnv('HOUSEOS_RESEND_KEY','fixture');
 vi.stubEnv('HOUSEOS_MAIL_FROM','house@example.invalid');
 f.stage.mockResolvedValue({id:'fixture',displayName:'Owner 1',role:'Owner',active:false,userCode:'77'});
});
afterEach(()=>vi.unstubAllEnvs());
it('requires a current owner, same origin and the exact preconfigured recipient',async()=>{
 f.role='General Manager';expect((await invite()).status).toBe(403);
 f.role='Owner';expect((await invite({},'https://elsewhere.invalid')).status).toBe(403);
 expect((await invite({expectedRecipient:'another@example.invalid'})).status).toBe(403);
 expect((await invite({pin:'1234'})).status).toBe(403);
 expect(f.stage).not.toHaveBeenCalled();expect(f.send).not.toHaveBeenCalled();
});
it('stores the grant and audit before sending setup mail',async()=>{
 const result=await invite();expect(result.status).toBe(200);
 expect(f.assign).toHaveBeenCalledWith('fixture',{permissions:'ROLE_DEFAULT',properties:'ALL'},'Fixture',{});
 expect(f.audit).toHaveBeenCalledBefore(f.send);
 expect(f.send).toHaveBeenCalledOnce();
});
it('does not deliver an invitation if the audit fails',async()=>{
 f.audit.mockRejectedValueOnce(Error('audit unavailable'));
 expect((await invite()).status).toBe(503);expect(f.send).not.toHaveBeenCalled();
});
