import {afterEach,expect,it,vi} from 'vitest';
import {measureActionPhase,withActionTiming} from '../src/server/action-timing';
afterEach(()=>vi.unstubAllEnvs());
const preview=()=>{vi.stubEnv('VERCEL_ENV','preview');vi.stubEnv('HOUSEOS_PREVIEW_ISOLATED','true');vi.stubEnv('HOUSEOS_PREVIEW_SUPABASE_REF','ibpervapzxpkpxhuownv')};
it('keeps response status/body and isolates concurrent request measurements',async()=>{
 preview();const [one,two]=await Promise.all([withActionTiming(async()=>{await measureActionPhase('one',async()=>{});return Response.json({ok:false},{status:409})}),withActionTiming(async()=>{await measureActionPhase('two',async()=>{});return Response.json({ok:true})})]);
 expect(one.status).toBe(409);expect(await one.json()).toEqual({ok:false});expect(one.headers.get('server-timing')).toContain('one;');expect(one.headers.get('server-timing')).not.toContain('two;');expect(two.headers.get('server-timing')).not.toContain('one;');
});
it('does not activate in Production even with Preview flags',async()=>{preview();vi.stubEnv('VERCEL_ENV','production');const result=await withActionTiming(async()=>Response.json({ok:true}));expect(result.headers.has('server-timing')).toBe(false)});
it('does not swallow a persistence or authorization failure',async()=>{preview();const error=new Error('storage rejected');await expect(withActionTiming(async()=>{throw error})).rejects.toBe(error)});
