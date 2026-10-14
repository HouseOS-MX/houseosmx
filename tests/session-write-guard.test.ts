import {describe,expect,it,vi} from 'vitest';
import {sessionWriteGuard,type SessionVerification} from '@/lib/session-write-guard';
describe('uncertain session client interlock',()=>{
 it.each(['VERIFICATION_UNAVAILABLE','CONFIRMED_UNAUTHENTICATED'] as SessionVerification[])('blocks every operational mutation while %s without sending it',async state=>{
  const transport=vi.fn(async()=>Response.json({ok:true})),guard=sessionWriteGuard(transport,()=>state,'http://house.test');
  for(const method of ['POST','PUT','PATCH','DELETE'])await expect(guard('/api/shared/tools',{method})).rejects.toThrow('not saved');
  await expect(guard(new Request('http://house.test/tools/events',{method:'POST'}))).rejects.toThrow('not saved');expect(transport).not.toHaveBeenCalled();
 });
 it('allows verification, intentional authentication actions and verified writes without changing requests',async()=>{
  let state:SessionVerification='VERIFICATION_UNAVAILABLE';const transport=vi.fn(async()=>Response.json({ok:true})),guard=sessionWriteGuard(transport,()=>state,'http://house.test');
  await guard('/api/auth/status');for(const path of ['login','bootstrap','logout'])await guard('/api/auth/'+path,{method:'POST'});
  expect(transport).toHaveBeenCalledTimes(4);state='AUTHENTICATED';const init={method:'PUT',body:'canonical command'};await guard('/api/shared/tools',init);expect(transport).toHaveBeenLastCalledWith('/api/shared/tools',init);
 });
});
