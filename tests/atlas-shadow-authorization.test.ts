import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({access:vi.fn(),execute:vi.fn()}));
vi.mock('@/server/atlas-store',()=>({atlasAccessAllowed:mocks.access}));
vi.mock('@/server/atlas-tool-layer',()=>({executeAtlasTool:mocks.execute}));
import {runAtlasShadow} from '@/server/atlas-shadow-service';

const input={question:'What matters now?',propertyId:'8335835769864192',occurrenceId:'EVENT-1',asOf:'2026-09-22T03:00:00.000Z'};
const user=(role:string)=>({id:role,displayName:role,userCode:'01',role,active:true}) as never;
describe('Live Shadow management authorization and kill switch',()=>{
 beforeEach(()=>{delete process.env.HOUSEOS_ATLAS_ENABLED;delete process.env.ATLAS_SHADOW_MODE_ENABLED;mocks.access.mockReset().mockResolvedValue(true);mocks.execute.mockReset().mockResolvedValue({ok:false,error:{code:'CONTEXT_NOT_FOUND',message:'No context.'},meta:{}})});
 afterEach(()=>{delete process.env.HOUSEOS_ATLAS_ENABLED;delete process.env.ATLAS_SHADOW_MODE_ENABLED});
 it.each(['Owner','General Manager'])('admits an enabled %s through role authorization to the typed context boundary',async role=>{await expect(runAtlasShadow(user(role),input)).rejects.toMatchObject({code:'CONTEXT_UNAVAILABLE'});expect(mocks.access).toHaveBeenCalledWith(role,role);expect(mocks.execute).toHaveBeenCalledOnce()});
 it.each(['Reception','Volunteer','Bar'])('denies %s before any typed source read',async role=>{await expect(runAtlasShadow(user(role),input)).rejects.toMatchObject({code:'FORBIDDEN',status:403});expect(mocks.execute).not.toHaveBeenCalled()});
 it('denies a management user whose existing Atlas access is disabled',async()=>{mocks.access.mockResolvedValue(false);await expect(runAtlasShadow(user('Owner'),input)).rejects.toMatchObject({code:'FORBIDDEN'});expect(mocks.execute).not.toHaveBeenCalled()});
 it.each(['HOUSEOS_ATLAS_ENABLED','ATLAS_SHADOW_MODE_ENABLED'])('honors the %s global kill switch before authorization or reads',async variable=>{process.env[variable]='false';await expect(runAtlasShadow(user('Owner'),input)).rejects.toMatchObject({code:'ATLAS_DISABLED',status:503});expect(mocks.access).not.toHaveBeenCalled();expect(mocks.execute).not.toHaveBeenCalled()});
});
