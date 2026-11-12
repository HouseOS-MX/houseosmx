import {expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({doc:null as any}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>m.doc}));
vi.mock('@/server/audit-ledger',()=>({appendAuditLedger:vi.fn()}));
import {readOperatingMode} from '@/server/operating-mode';
it('does not authorize the normalized DEVELOPMENT fallback or discard a raw go-live marker',async()=>{
 for(const state of [undefined,{}, {propertyId:'8335835769864192',mode:'UNKNOWN',history:[]},{propertyId:'8335835769864192',mode:'DEVELOPMENT',goLiveAt:'2026-11-11T12:00:00Z',history:[]}]){m.doc=state?{revision:1,state}:null;expect((await readOperatingMode()).prelaunchCalendarAdmission).toBe(false);}
 m.doc={revision:1,state:{propertyId:'8335835769864192',mode:'DEVELOPMENT',history:[]}};expect((await readOperatingMode()).prelaunchCalendarAdmission).toBe(true);
});
