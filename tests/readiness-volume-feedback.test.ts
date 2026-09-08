import {it,expect,vi} from 'vitest';
vi.mock('@/server/house-store',()=>({getSharedDocument:vi.fn()}));
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {requirementReadiness,type RequirementReadinessIssue} from '@/domain/requirement-readiness';
import {RequirementReadinessNotice} from '@/components/RequirementReadinessNotice';
import {buildPreviewGuestSource,previewGuestFixturesAllowed} from '@/server/preview-guest-fixtures';
it('summarizes 102 issues while preserving every detailed source and raw value',()=>{
 const issues:RequirementReadinessIssue[]=Array.from({length:102},(_,n)=>({code:'UNRESOLVED_CREATION_TIMESTAMP',status:'UNRESOLVED',sourceRef:`SYNTHETIC-VOLUME-${n}`,rawCreation:'03:27 AM'}));
 const r=requirementReadiness(issues);expect(r.readiness).toBe('INCOMPLETE');expect(r.message.length).toBeLessThan(400);expect(r.message).not.toContain('SYNTHETIC-VOLUME');expect(r.issues).toEqual(issues);
 const html=renderToStaticMarkup(createElement(RequirementReadinessNotice,r));expect(html).toContain('View timestamp diagnostics (102)');expect(html).toContain('<details>');expect(html).not.toContain('<details open');for(const x of issues)expect(html).toContain(x.sourceRef);
});
it('generates twenty synthetic turnover sources only behind the existing isolated Preview gate',()=>{
 expect(previewGuestFixturesAllowed({VERCEL_ENV:'production',HOUSEOS_PREVIEW_SYNTHETIC_GUESTS:'true',HOUSEOS_PREVIEW_ISOLATED:'true',HOUSEOS_PREVIEW_SUPABASE_REF:'ibpervapzxpkpxhuownv',SUPABASE_URL:'https://ibpervapzxpkpxhuownv.supabase.co'})).toBe(false);
 const fixture=buildPreviewGuestSource({enabled:true,runTag:'PR65-VOLUME',operatingDate:'2026-09-07',birthdaySource:'READY',timestampVolume:true,startedAt:'2026-09-07T12:00:00Z',expiresAt:'2026-09-07T16:00:00Z'},new Date('2026-09-07T13:00:00Z'));
 expect(fixture.today.departures).toHaveLength(20);expect(fixture.today.departures.every(x=>x.reservationID.startsWith('SYNTHETIC-PR78-'))).toBe(true);
});
