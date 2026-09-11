import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import {operatingDateFor} from '@/domain/operating-day';
import {currentRequirementProjection} from '@/domain/current-requirement-projection';
const mocks=vi.hoisted(()=>({doc:null as any,save:vi.fn(),publish:vi.fn(),existing:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:async()=>mocks.doc,saveSharedDocument:mocks.save}));
vi.mock('@/server/operating-mode',()=>({readOperatingMode:async()=>({state:{mode:'DEVELOPMENT'}})}));
vi.mock('@/server/audit-ledger',()=>({appendAuditLedger:async()=>{},changedTopLevelKeys:()=>['operatingDate']}));
vi.mock('@/server/published-daily-house-brief',()=>({publishDailyBrief:mocks.publish,readPublishedDailyBrief:mocks.existing}));
vi.mock('@/server/operational-reporting-daily',()=>({captureOperationalReportingCheckpoint:async()=>({status:'COMPLETE',checkpoint:{operatingDate:'2026-09-08'}})}));
import {runMorningCycle,briefPublicationWindowOpen} from '@/server/morning-cycle';
const row=(id:string,createdAt:string)=>({id,source:'CLOUDBEDS',sourceRef:id,createdAt,policy:{}} as Requirement);
const current=row('current','2026-09-08T12:50:00Z'),obsolete=row('obsolete','2026-09-07T15:00:00Z'),newWork=row('new','2026-09-08T13:01:00Z');
beforeEach(()=>{vi.useFakeTimers();mocks.doc={revision:10,state:{operatingDate:'2026-09-07',tasks:[],auditTrail:[]}};mocks.existing.mockResolvedValue(null);mocks.publish.mockResolvedValue({generatedAt:'2026-09-08T13:05:00Z'});mocks.save.mockImplementation(async(_scope,state)=>{mocks.doc={revision:mocks.doc.revision+1,state};return{ok:true,document:mocks.doc}})});
afterEach(()=>{vi.useRealTimers();vi.clearAllMocks()});
it('07:05 computes the new date from the 07:00 boundary and rolls once',async()=>{
 vi.setSystemTime(new Date('2026-09-08T13:05:00Z'));expect(operatingDateFor()).toBe('2026-09-08');
 expect((await runMorningCycle({actor:'TEST',note:'local'})).rolledOver).toBe(true);
 expect(mocks.doc.state.operatingDate).toBe('2026-09-08');
 await runMorningCycle({actor:'TEST',note:'repeat'});expect(mocks.save).toHaveBeenCalledTimes(1);
});
it('after rollover current pre-07 work survives and obsolete prior-day work is excluded',()=>{
 expect(currentRequirementProjection([current,obsolete,newWork],'DEVELOPMENT','2026-09-08',new Set(['current','new']))).toEqual([current,newWork]);
 expect(current.createdAt).toBe('2026-09-08T12:50:00Z');
});
it('stale day without current coverage cannot revive dated source work',()=>{
 vi.setSystemTime(new Date('2026-09-08T13:02:00Z'));expect(operatingDateFor()).toBe('2026-09-08');
 expect(mocks.doc.state.operatingDate).toBe('2026-09-07');
 // Control Queue supplies no current-source exception when queue.date differs from stored House date.
 expect(currentRequirementProjection([current,obsolete,newWork],'DEVELOPMENT',mocks.doc.state.operatingDate,new Set())).toEqual([]);
});
it('browser fallback at 07:02 can roll over without publishing before the 07:05 gate',async()=>{
 vi.setSystemTime(new Date('2026-09-08T13:02:00Z'));expect(briefPublicationWindowOpen()).toBe(false);
 const result=await runMorningCycle({actor:'TEST',note:'browser fallback'});
 expect(result.rolledOver).toBe(true);expect(result.reason).toBe('BRIEF_PUBLICATION_WINDOW_PENDING');expect(mocks.publish).not.toHaveBeenCalled();
});
