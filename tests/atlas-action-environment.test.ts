import {afterEach,describe,expect,it,vi} from 'vitest';
import {assertAtlasActionEnvironment,atlasActionProjectRef} from '@/server/atlas-action-environment';

afterEach(()=>vi.unstubAllEnvs());

describe('Phase 10 isolated action environment gate',()=>{
 it('allows the test harness without a database credential',()=>{vi.stubEnv('NODE_ENV','test');expect(assertAtlasActionEnvironment().mode).toBe('test')});
 it('allows only the named hosted isolated preview and Supabase project',()=>{vi.stubEnv('NODE_ENV','production');vi.stubEnv('VERCEL','1');vi.stubEnv('VERCEL_ENV','preview');vi.stubEnv('VERCEL_TARGET_ENV','houseos-isolated-preview');vi.stubEnv('SUPABASE_URL','https://ibpervapzxpkpxhuownv.supabase.co');expect(assertAtlasActionEnvironment()).toEqual({mode:'isolated-preview',projectRef:'ibpervapzxpkpxhuownv'})});
 it('fails closed for Vercel Production even with the isolated project',()=>{vi.stubEnv('NODE_ENV','production');vi.stubEnv('VERCEL','1');vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('VERCEL_TARGET_ENV','houseos-isolated-preview');vi.stubEnv('SUPABASE_URL','https://ibpervapzxpkpxhuownv.supabase.co');expect(()=>assertAtlasActionEnvironment()).toThrow(/disabled outside/) });
 it('fails closed for any other Supabase project',()=>{vi.stubEnv('NODE_ENV','production');vi.stubEnv('VERCEL','1');vi.stubEnv('VERCEL_ENV','preview');vi.stubEnv('VERCEL_TARGET_ENV','houseos-isolated-preview');vi.stubEnv('SUPABASE_URL','https://production-project.supabase.co');expect(atlasActionProjectRef()).toBe('production-project');expect(()=>assertAtlasActionEnvironment()).toThrow(/disabled outside/) });
});
