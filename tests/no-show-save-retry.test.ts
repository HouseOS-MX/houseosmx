import {describe,expect,it,vi} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import type {DatabaseSync} from 'node:sqlite';
import {newNoShowCaseControl,type NoShowResolutionInput} from '@/domain/front-desk-no-show';
import {seedRuntime} from '@/simulator/seed';
vi.mock('@/server/requirement-engine',()=>({reconcileRequirements:async()=>[]}));

describe('saved no-show resolution',()=>{
 it('records one audit for a simultaneous retry and preserves a later correction',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'houseos-no-show-retry-'));
  try{
   for(const name of ['VERCEL','VERCEL_ENV','SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(name,'');
   vi.stubEnv('HOUSEOS_DB_PATH',join(dir,'test.sqlite'));
   vi.stubGlobal('fetch',()=>{throw Error('External requests disabled');});
   const {getSharedDocument,saveSharedDocument}=await import('@/server/house-store');
   const {listOperationalEvents}=await import('@/server/binding-store');
   const {submitNoShowResolution}=await import('@/server/front-desk-no-show');
  const id='synthetic-retry-'+crypto.randomUUID();
  const at=new Date().toISOString();
  const noShow=newNoShowCaseControl({reservationID:id,guestName:'Synthetic',detectionKind:'EXPLICIT_NO_SHOW',path:'ONE_NIGHT',nights:1,checkIn:'2026-12-03',checkOut:'2026-12-04',sourceStatus:'no_show',operatingDate:'2026-12-04',observedAt:at});
  const before=await getSharedDocument('house');
  const state={...seedRuntime,guestCases:[{id,guest:'Synthetic',category:'No-show',reservationID:id,noShow}],auditTrail:[]};
  expect((await saveSharedDocument('house',state,before?.revision||0,'Synthetic')).ok).toBe(true);
  const original:NoShowResolutionInput={contactOutcome:'NOT_REQUIRED',paymentOutcome:'NO_CHARGE',inventoryOutcome:'HELD',reservationOutcome:'NO_SHOW_CONFIRMED',resolutionNote:'Synthetic first resolution.'};
  const submit=(command:NoShowResolutionInput,expected:string)=>submitNoShowResolution(id,command,'Synthetic Reception',expected);
  const [a,b]=await Promise.all([submit(original,''),submit(original,'')]);
  expect(a.caseRecord.noShow?.resolutionAuditId).toBe(b.caseRecord.noShow?.resolutionAuditId);
  expect(await listOperationalEvents({entityId:id})).toHaveLength(1);
  const correction={...original,resolutionNote:'Synthetic corrected outcome.'};
  const confirmed=await submit(correction,a.caseRecord.noShow!.resolutionSubmittedAt!);
  await expect(submit(original,'')).rejects.toThrow('resolution changed');
  expect(confirmed.caseRecord.noShow?.resolutionNote).toBe(correction.resolutionNote);
  expect(await listOperationalEvents({entityId:id})).toHaveLength(2);
  }finally{
   const opened=globalThis as typeof globalThis & {__houseOsDb?:DatabaseSync;__houseOsBindingDb?:DatabaseSync};
   opened.__houseOsDb?.close();opened.__houseOsBindingDb?.close();delete opened.__houseOsDb;delete opened.__houseOsBindingDb;
   vi.unstubAllEnvs();vi.unstubAllGlobals();rmSync(dir,{recursive:true,force:true});
  }
 });
});
