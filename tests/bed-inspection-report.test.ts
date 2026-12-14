import {afterEach,expect,it,vi} from 'vitest';
import {inspectionDays,canReadBedInspections} from '@/domain/bed-inspection-report';
import {TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import {masterAccessProfile} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {inspectionReport} from '@/server/bed-inspection-report';
import {readBedInspectionEvents} from '@/server/binding-store';

const now=new Date('2026-12-10T21:00:00Z'),days=inspectionDays('2026-12-09','2026-12-10',now);
const units=[{roomID:'sample',roomName:'12 - bed 5'}];
const event={roomID:'sample',houseRoomId:'room-12',workId:'example',status:'VERIFIED',verifier:'Test Staff',verifiedAt:'2026-12-10T20:50:59Z',acceptanceStandard:'TURNOVER_VERIFIED_READY_V1',acceptanceCriteria:TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),guestName:'PRIVATE'};
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});
it('shows the saved time and staff without guest fields, preserves new inspections and skips duplicate receipts',()=>{
 const report=inspectionReport(days,[event,event,{...event,verifiedAt:'2026-12-10T20:30:00Z'}],units,now);
 expect(report.days[0].rows.map(r=>r.time)).toEqual(['14:30:00','14:50:59']);
 expect(report.days[0].rows[1]).toMatchObject({unit:'12 · El Wonderwall · Bed 5',verifier:'Test Staff',checks:12});
 expect(report.days[1].rows).toHaveLength(0);
 expect(JSON.stringify(report)).not.toContain('PRIVATE');
});
it('separates days at 07:00 in Mexico City, excludes out-of-range and future records',()=>{
 const saved=['2026-12-10T13:00:00Z','2026-12-10T12:59:59Z','2026-12-09T12:59:59Z','2026-12-10T22:00:00Z'].map(verifiedAt=>({...event,verifiedAt}));
 const report=inspectionReport(days,saved,[],now);
 expect(report.days.map(d=>d.rows.map(r=>r.time))).toEqual([['07:00:00'],['06:59:59']]);
 expect(report.days[1].rows[0].nextMorning).toBe(true);
 expect(report.days[0].rows[0].unit).toContain('Bed unconfirmed');
});
it('shows private rooms once and refuses invalid evidence or a conflicting room label',()=>{
 expect(inspectionReport(days,[{...event,houseRoomId:'room-3'}],[],now).days[0].rows[0].unit).toBe('03 · Privada–México Mágico');
 expect(inspectionReport(days,[event],[{roomID:'sample',roomName:'10 - bed 6'}],now).days[0].rows[0].unit).toContain('Bed unconfirmed');
 expect(()=>inspectionReport(days,[{...event,acceptanceCriteria:[]}],units,now)).toThrow();
});
it('rejects malformed, reversed, future and oversized ranges',()=>{
 for(const [a,b] of [['2026-02-30','2026-03-01'],[days[1],days[0]],['2026-12-11','2026-12-11'],['2026-12-03',days[1]]])expect(()=>inspectionDays(a,b,now)).toThrow();
});
it('requires both report rights and access to the property even through a direct URL',()=>{
 const path='/tools/reports/bed-inspections';
 expect(canAccessProductionPath(masterAccessProfile,path)).toBe(true);
 expect(canReadBedInspections(null)).toBe(false);
 expect(canAccessProductionPath({...masterAccessProfile,permissions:['TOOLS_REPORTS']},path)).toBe(false);
 expect(canReadBedInspections({...masterAccessProfile,properties:['OTHER']})).toBe(false);
 expect(canReadBedInspections({...masterAccessProfile,permissions:['REPORT_HOUSEKEEPING_VIEW']})).toBe(false);
});
it('bounds saved event reads and retrieves every page without reservation data',async()=>{
 vi.stubEnv('SUPABASE_URL','https://example.invalid');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','synthetic');
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json(Array(500).fill(event))).mockResolvedValueOnce(Response.json([event]));
 vi.stubGlobal('fetch',fetcher);
 expect(await readBedInspectionEvents('2026-12-09','2026-12-12')).toHaveLength(501);
 const query=new URL(fetcher.mock.calls[1][0]).searchParams;
 expect(query.get('offset')).toBe('500');
 expect(query.get('property_id')).toBe('eq.8335835769864192');
 expect(query.getAll('occurred_at')).toEqual(['gte.2026-12-09','lt.2026-12-12']);
 expect(query.get('select')).not.toMatch(/guest|reservation|\*/i);
});

import {observeTurnovers} from '@/server/turnover-inspection-history';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
it('retains the first confirmed reoccupation with no guest data and no inferred inspection',()=>{
 const date=days[1],asOf=now.toISOString(),property={id:'8335835769864192'};
 const pms={date,asOf,property,counts:{housekeepingAvailable:true},activity:{inHouseUnits:1,inHouseUnitIds:['sample']},
   housekeeping:[{...units[0],roomOccupied:true,occupancyState:'OCCUPIED'}],
   completedMapUses:{sample:{date,stay:'PRIVATE',segment:'PRIVATE'}}} as CloudbedsTodaySnapshot;
 const queue={property,date,asOf,sourceFreshness:'LIVE',turnover:[]} as unknown as CloudbedsWorkQueue;
 const first=observeTurnovers([],pms,queue);
 expect(first).toEqual([{roomID:'sample',workId:'turnover-'+date+'-sample',label:'12 · El Wonderwall · Bed 5',occupiedAt:asOf}]);
 expect(observeTurnovers(first,pms,queue)).toBe(first);
 expect(observeTurnovers([],{...pms,completedMapUses:{}},queue)).toEqual([]);
 expect(observeTurnovers([],pms,{...queue,sourceFreshness:'STALE'})).toEqual([]);
 expect(observeTurnovers([],{...pms,housekeeping:[...pms.housekeeping,...pms.housekeeping]},queue)).toEqual([]);
 const pending=observeTurnovers([],{...pms,activity:undefined},queue);
 expect(pending).toEqual([]);
 const history=new Map([[date,first]]);
 expect(inspectionReport(days,[event],units,now,history).days[0].missing).toEqual([first[0].label]);
 const match={...event,workId:first[0].workId};
 expect(inspectionReport(days,[match],units,now,history).days[0].missing).toEqual([]);
 expect(inspectionReport(days,[match],units,now,new Map([[date,[{...first[0],occupiedAt:'2026-12-10T20:00:00Z'}]]])).days[0].missing).toEqual([first[0].label]);
 expect(inspectionReport(days,[],units,now,history).days[0].rows).toEqual([]);
});
