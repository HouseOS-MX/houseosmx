import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {TurnoverPlanningBridge} from '@/components/TurnoverPlanningBridge';
import {CanonicalBirthdayCoverage} from '@/components/CanonicalBirthdayCoverage';
import {TomorrowLookAhead} from '@/components/TomorrowLookAheadBridge';

const fixture=vi.hoisted(()=>({canonical:true}));
vi.mock('next/navigation',()=>({usePathname:()=>'/operations/overview'}));
let view:ReactTestRenderer|undefined;
const value={textContent:'14',title:'',removeAttribute:()=>{}},meta={textContent:'No saved Housekeeping work; verified readiness is not established.'};
beforeEach(()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);fixture.canonical=true;value.textContent='14';meta.textContent='No saved Housekeeping work; verified readiness is not established.';
 class Cell{closest(){return fixture.canonical?{}:null}querySelector(selector:string){return selector==='b'?value:meta}removeAttribute(){}}
 const cell=new Cell();vi.stubGlobal('HTMLElement',Cell);vi.stubGlobal('document',{body:{},querySelectorAll:()=>[{textContent:'Turnover units',parentElement:cell}]});
 vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{fn();return 1});vi.stubGlobal('cancelAnimationFrame',vi.fn());vi.stubGlobal('MutationObserver',class{observe(){}disconnect(){}});
 vi.stubGlobal('window',{setInterval:vi.fn(()=>1),clearInterval:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,plannedUnits:999,releasedUnits:998,pendingDepartureUnits:1,extendedUnits:2,scheduledUnits:1001})));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});

describe('canonical Overview context retains its own evidence',()=>{
 it('legacy turnover planning cannot replace canonical demand or the missing-work warning',async()=>{await act(async()=>{view=create(<TurnoverPlanningBridge/>)});expect(value.textContent).toBe('14');expect(meta.textContent).toContain('No saved Housekeeping work');expect(fetch).toHaveBeenCalledTimes(1)});
 it('the existing noncanonical planning decoration remains operational',async()=>{fixture.canonical=false;await act(async()=>{view=create(<TurnoverPlanningBridge/>)});expect(value.textContent).toBe('999');expect(meta.textContent).toBe('998 released to cleaning · 1 still in house · 2 extended')});
 it('the shared cake renders aggregate evidence without a request or guest-detail action',async()=>{await act(async()=>{view=create(<CanonicalBirthdayCoverage coverage={{expectedGuests:94,dobKnown:83,dobUnknown:11,dobCoverageStatus:'AVAILABLE',coveragePct:83/94*100,populationComplete:false,populationAsOf:'2026-10-27T19:00:00Z',dobEvidenceAsOf:'2026-10-27T18:55:00Z'}} birthdayToday/>)});expect(JSON.stringify(view!.toJSON())).toContain('83/94 DOBs');expect(view!.root.findAllByType('svg')).toHaveLength(3);expect(view!.root.findAllByType('button')).toHaveLength(0);expect(fetch).not.toHaveBeenCalled()});
 it('missing DOB coverage stays unavailable instead of manufacturing a zero',async()=>{await act(async()=>{view=create(<CanonicalBirthdayCoverage/>)});expect(JSON.stringify(view!.toJSON())).toContain('DOB UNAVAILABLE');expect(JSON.stringify(view!.toJSON())).not.toContain('0/0 DOBs');expect(fetch).not.toHaveBeenCalled()});
 it('Tomorrow shares published programming and count-only birthdays without new reads',async()=>{await act(async()=>{view=create(<TomorrowLookAhead baseDate="2026-10-27" projection={{date:'2026-10-28',items:[{id:'synthetic',type:'ACTIVITY',title:'Synthetic tomorrow',start:'20:00',end:'23:00',location:'Rooftop',owner:'Synthetic Lead'}],birthdays:2}} guestIntel={null} guestFailed={false}/>)});const text=JSON.stringify(view!.toJSON());expect(text).toContain('Synthetic tomorrow');expect(text).toContain('confirmed birthday stay');expect(text).not.toMatch(/guestName|reservationID|birthDate/);expect(fetch).not.toHaveBeenCalled()});
 it('an unavailable Tomorrow birthday source is not described as a confirmed absence',async()=>{await act(async()=>{view=create(<TomorrowLookAhead baseDate="2026-10-27" projection={{date:'2026-10-28',items:[],birthdays:null}} guestIntel={null} guestFailed/>)});expect(JSON.stringify(view!.toJSON())).toContain('birthday count unavailable');expect(JSON.stringify(view!.toJSON())).not.toContain('or confirmed birthday stay tomorrow');expect(fetch).not.toHaveBeenCalled()});
});
