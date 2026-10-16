import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {currentRequirementProjection} from '@/domain/current-requirement-projection';
import {preserveDevelopmentArchive} from '@/domain/house-transport';
import type {Requirement} from '@/domain/requirement';
const db=vi.hoisted(()=>({doc:null as any,saves:0,conflicts:0,fail:false}));
vi.mock('@/server/house-db',()=>({
 getSharedDocument:(scope:string)=>scope==='house'?structuredClone(db.doc):null,
 saveSharedDocument:(scope:string,state:unknown,revision:number)=>{
  if(db.fail)throw new Error('storage unavailable');
  if(db.conflicts-->0||revision!==db.doc.revision)return{ok:false,current:db.doc};
  db.saves++;db.doc={...db.doc,state:preserveDevelopmentArchive(db.doc.state,state,'DEVELOPMENT'),revision:revision+1};return{ok:true,document:structuredClone(db.doc)};
 }
}));
vi.mock('@/server/operating-mode',()=>({readOperatingMode:async()=>({state:{mode:'DEVELOPMENT'}})}));
vi.mock('@/server/audit-ledger',()=>({appendAuditLedger:async()=>{},changedTopLevelKeys:()=>['operatingDate']}));
import {getSharedDocument} from '@/server/house-store';
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-09-08T13:02:00Z'));
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(key,'');
 db.doc={scope:'house',revision:4,state:{operatingDate:'2026-09-07',tasks:[{id:'old',status:'OPEN'}],auditTrail:[{id:'original'}],guestCases:[{id:'protected',status:'OPEN'}]}};
 db.saves=0;db.conflicts=0;db.fail=false;
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});
it('first read at 07:00 completes rollover without waiting for a scheduler',async()=>{
 vi.setSystemTime(new Date('2026-09-08T13:00:00Z'));
 const doc=await getSharedDocument('house');expect((doc!.state as any).operatingDate).toBe('2026-09-08');expect(db.saves).toBe(1);
});
it('07:02 read preserves history/protected cases and exposes current work, not yesterday',async()=>{
 const before=structuredClone(db.doc.state);const doc=await getSharedDocument('house');const state=doc!.state as any;
 expect(db.doc.state.developmentTaskArchive[0].tasks).toEqual(before.tasks);expect(state.auditTrail[1]).toEqual(before.auditTrail[0]);expect(state.guestCases).toEqual(before.guestCases);
 const rows=[['current','2026-09-08T12:50:00Z'],['old','2026-09-07T15:00:00Z'],['new','2026-09-08T13:01:00Z']].map(([id,createdAt])=>({id,source:'CLOUDBEDS',sourceRef:id,createdAt,policy:{}} as Requirement));
 expect(currentRequirementProjection(rows,'DEVELOPMENT',state.operatingDate,new Set(['current','new'])).map(r=>r.id)).toEqual(['current','new']);
});
it('concurrent and repeated readers archive once and do not rewrite history',async()=>{
 await Promise.all([getSharedDocument('house'),getSharedDocument('house'),getSharedDocument('house')]);
 const state=structuredClone(db.doc.state);await getSharedDocument('house');expect(db.saves).toBe(1);expect(db.doc.state).toEqual(state);
});
it('stale revision retries read canonical state before returning',async()=>{db.conflicts=1;expect((await getSharedDocument('house'))!.revision).toBe(5);expect(db.saves).toBe(1)});
it('storage failure and exhausted conflicts fail instead of returning yesterday',async()=>{
 db.fail=true;await expect(getSharedDocument('house')).rejects.toThrow('storage unavailable');
 db.fail=false;db.conflicts=3;await expect(getSharedDocument('house')).rejects.toThrow('House state changed');expect(db.saves).toBe(0);
});
it('06:59 remains the previous operating day without a write',async()=>{vi.setSystemTime(new Date('2026-09-08T12:59:59Z'));expect((await getSharedDocument('house'))!.revision).toBe(4);expect(db.saves).toBe(0)});
