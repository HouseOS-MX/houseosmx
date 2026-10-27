import {beforeEach,afterEach,describe,expect,it,vi} from 'vitest';
import {clientSecurityIdentity,establishClientSecurity,clearClientSecurity,getClientSecuritySnapshot,pauseClientSecurity,scopedClientCacheKey} from '@/lib/client-security-context';
import {requestOverviewSource} from '@/lib/use-overview-source';
import {sessionReadGuard} from '@/lib/session-read-guard';
import {overviewFinancialAccess} from '@/domain/overview-financial-access';
import {rolePermissions,positions,type AccessProfile} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
const owner={id:'synthetic-owner',role:'Owner'},profile:AccessProfile={id:'fixture',label:'Synthetic',mode:'USER',properties:['8335835769864192'],permissions:['HOUSE_OVERVIEW_VIEW','OWNER_FINANCIAL_PULSE']};
const authorize=()=>establishClientSecurity(owner,profile);
beforeEach(()=>{clearClientSecurity();authorize()});afterEach(()=>{clearClientSecurity();vi.unstubAllGlobals()});
describe('security-context request and cache isolation',()=>{
 it('coalesces compatible authenticated in-flight readers without a completed-value cache',async()=>{
  let finish!:(x:number)=>void;const loader=vi.fn(()=>new Promise<number>(r=>finish=r));const a=requestOverviewSource('finance',loader),b=requestOverviewSource('finance',loader);finish(3);expect(await Promise.all([a,b])).toEqual([3,3]);expect(loader).toHaveBeenCalledTimes(1);
  expect(await requestOverviewSource('finance',async()=>4)).toBe(4);
 });
 it.each(['account','property','permission','reauthentication'])('isolates %s transitions and rejects late old data',async variant=>{
  let finish!:(x:number)=>void;const old=requestOverviewSource('finance',()=>new Promise<number>(r=>finish=r));const denial=expect(old).rejects.toThrow('Access changed');
  if(variant==='account')establishClientSecurity({...owner,id:'synthetic-other'},profile);
  if(variant==='property')establishClientSecurity(owner,profile,'different-property');
  if(variant==='permission')establishClientSecurity(owner,{...profile,permissions:['HOUSE_OVERVIEW_VIEW']});
  if(variant==='reauthentication'){clearClientSecurity();authorize()}
  expect(await requestOverviewSource('finance',async()=>2)).toBe(2);finish(1);await denial;
 });
 it('aborts context-owned request signals when authority changes',async()=>{let signal!:AbortSignal;const pending=requestOverviewSource('finance',s=>{signal=s;return new Promise<number>(r=>s.addEventListener('abort',()=>r(1)))});const denied=expect(pending).rejects.toThrow('Access changed');clearClientSecurity();expect(signal.aborted).toBe(true);await denied});
 it('normalizes effective entitlement ordering without treating labels as authority',()=>{const a=clientSecurityIdentity(owner,profile),b=clientSecurityIdentity(owner,{...profile,label:'Renamed',permissions:['OWNER_FINANCIAL_PULSE','HOUSE_OVERVIEW_VIEW','HOUSE_OVERVIEW_VIEW']});expect(a).toBe(b)});
 it('does not allow reads while authority is paused or signed out',async()=>{pauseClientSecurity();await expect(requestOverviewSource('finance',async()=>1)).rejects.toThrow('Access changed');clearClientSecurity();await expect(requestOverviewSource('finance',async()=>1)).rejects.toThrow('Access changed')});
 it('separates persistent snapshot namespaces for effective permissions and property',()=>{const a=scopedClientCacheKey('house');establishClientSecurity(owner,{...profile,permissions:[]});const b=scopedClientCacheKey('house');establishClientSecurity(owner,profile,'other');const c=scopedClientCacheKey('house');expect(new Set([a,b,c]).size).toBe(3)});
});
describe('read response guard',()=>{
 it('does not dispatch protected reads after sign-out or an authorization denial',async()=>{const source=vi.fn(async()=>new Response());const guarded=sessionReadGuard(source,'http://house.test');pauseClientSecurity('authorization denied',true);await expect(guarded('/api/shared/house')).rejects.toThrow('Access changed');clearClientSecurity();await expect(guarded('/api/shared/house')).rejects.toThrow('Access changed');expect(source).not.toHaveBeenCalled()});
 it('a transport-only status outage does not erase safe operational drafts when the existing server read still authorizes them',async()=>{pauseClientSecurity();await expect(sessionReadGuard(async()=>new Response(null,{status:200}),'http://house.test')('/api/money/payments')).resolves.toHaveProperty('status',200)});
 it.each([401,403])('invalidates financial authority on current HTTP %i',async status=>{const guarded=sessionReadGuard(async()=>new Response(null,{status}),'http://house.test');await guarded('/api/integrations/cloudbeds/finance');expect(getClientSecuritySnapshot().phase).toBe('PAUSED');expect(getClientSecuritySnapshot().reason).toBe('authorization denied')});
 it.each([200,502,503])('does not revoke authority for ordinary HTTP %i',async status=>{await sessionReadGuard(async()=>new Response(null,{status}),'http://house.test')('/api/integrations/cloudbeds/finance');expect(getClientSecuritySnapshot().phase).toBe('VERIFIED')});
 it('discards an old response and does not apply its denial to the new account',async()=>{let finish!:(r:Response)=>void;const guarded=sessionReadGuard(()=>new Promise(r=>finish=r),'http://house.test');const old=guarded('/api/shared/house');const denied=expect(old).rejects.toThrow('Access changed');establishClientSecurity({...owner,id:'other'},profile);finish(new Response(null,{status:401}));await denied;expect(getClientSecuritySnapshot().phase).toBe('VERIFIED')});
 it.each(['/api/auth/status','/api/shared/tools','https://public.test/api/source'])('does not treat intentional/infrastructure HTTP 403 on %s as a financial verdict',async url=>{await sessionReadGuard(async()=>new Response(null,{status:403}),'http://house.test')(url);expect(getClientSecuritySnapshot().phase).toBe('VERIFIED')});
 it('does not intercept writes handled by the existing write guard',async()=>{await sessionReadGuard(async()=>new Response(null,{status:403}),'http://house.test')('/api/shared/house',{method:'PUT'});expect(getClientSecuritySnapshot().phase).toBe('VERIFIED')});
});
describe('Overview mirrors existing server financial permissions without new grants',()=>{
 it.each(positions)('%s has only the existing effective financial capabilities',role=>{const permissions=expandPermissionCompatibility(rolePermissions[role]),p:AccessProfile={...profile,permissions};const access=overviewFinancialAccess(p),has=(name:string)=>permissions.includes(name as never);expect(access.finance).toBe(has('OWNER_FINANCIAL_PULSE'));expect(access.management).toBe(has('OWNER_FINANCIAL_HEALTH'));expect(access.liveBar).toBe(has('BAR_VIEW'));expect(access.closedBar).toBe(has('BAR_SALES_VIEW'));expect(access.bed).toBe(['ROOM_REVENUE_VIEW','FINANCIAL_HISTORY','OWNER_FINANCIAL_PULSE'].some(has));expect(access.bar).toBe(['BAR_VIEW','BAR_PERFORMANCE_VIEW','REPORT_FINANCE_VIEW'].some(has))});
 it('denies financial hooks for an inaccessible property or absent profile',()=>{expect(overviewFinancialAccess({...profile,properties:['other']}).any).toBe(false);expect(overviewFinancialAccess(null).any).toBe(false)});
});
