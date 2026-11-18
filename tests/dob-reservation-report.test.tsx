import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('react-dom',async original=>({...await original<typeof import('react-dom')>(),createPortal:(children:React.ReactNode)=>children}));
import {DobDetailDialog,type DobDetailResponse} from '@/components/BirthdayCoverageBridge';
let view:ReactTestRenderer|undefined;
const context=(size:number)=>({type:size===1?'SINGLE':'SHARED',expectedGuests:size,matchedGuests:size,unresolvedGuests:0,explanation:'Saved current PMS party size.'} as const);
const detail=()=>({ok:true,propertyId:'8335835769864192',date:'2026-11-18',asOf:'2026-11-18T17:00:00Z',coverage:{expectedGuests:7,dobKnown:2,dobUnknown:5},identifiedMissingCount:3,unattributedMissingCount:2,missingGuests:[{guestID:'solo',guestName:'Synthetic Solo',reservationID:'SYN-SINGLE',reservationContext:context(1)},{guestID:'a',guestName:'Synthetic Shared',reservationID:'SYN-SHARED',reservationContext:context(3)},{guestID:'unknown',guestName:'Synthetic Unknown',reservationID:'SYN-UNKNOWN'}].map(row=>({...row,dobStatus:'MISSING',checkIn:'2026-11-17',checkOut:'2026-11-21',checkInAudit:{attribution:'UNAVAILABLE'}})),unresolvedReservations:{status:'AVAILABLE',total:2,attributed:2,unattributed:0,explanation:null,reservations:[{reservationID:'SYN-UNLINKED-SINGLE',expectedGuests:1,matchedGuests:0,unresolvedGuests:1,reason:'MISSING_PROFILES',explanation:'Saved profile unavailable; identity unknown.'},{reservationID:'SYN-UNLINKED-SHARED',expectedGuests:2,matchedGuests:1,unresolvedGuests:1,reason:'UNIDENTIFIED_PROFILES',explanation:'An unnamed saved profile remains unmatched.'}]},tracking:{status:'NOT_CHECKED'},governedRequirement:null} as unknown as DobDetailResponse);
const props=(d=detail())=>({detail:d,loading:false,error:null,onClose:vi.fn(),onRefresh:vi.fn()});
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('document',{body:{}});vi.stubGlobal('fetch',vi.fn())});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
const text=()=>JSON.stringify(view!.toJSON());
it('shows all gap types in one report, separates guest and reservation counts, and makes no reads',async()=>{
 await act(async()=>{view=create(<DobDetailDialog {...props()} initialUnresolvedOpen/>)});
 for(const value of ['Single-person reservations','Shared / multiple-person reservations','Reservation size unknown','Synthetic Solo','Synthetic Shared','Synthetic Unknown','Single · 1 guest','Shared · 3 guests','Unknown · party size unknown','SYN-UNLINKED-SINGLE','SYN-UNLINKED-SHARED','guest counts, not reservation counts','not automatically a companion'])expect(text()).toContain(value);
 expect(fetch).not.toHaveBeenCalled();
});
it('keeps legacy or malformed named metadata in the unknown bucket without losing names',async()=>{
 const d=detail();d.missingGuests.forEach(row=>delete row.reservationContext);
 await act(async()=>{view=create(<DobDetailDialog {...props(d)}/>)});
 const group=view!.root.findByProps({'aria-label':'Reservation size unknown'});expect(group.findAllByType('li')).toHaveLength(3);
 expect(text()).toContain('Synthetic Solo');expect(text()).toContain('Unknown · party size unknown');
});
it('preserves grouping through retained refresh, reopening and the same authorized shared presentation',async()=>{
 const p=props();await act(async()=>{view=create(<DobDetailDialog {...p}/>)});await act(async()=>view!.update(<DobDetailDialog {...p} loading error="Saved read unavailable"/>));
 expect(text()).toContain('Synthetic Shared');expect(text()).toContain('Last confirmed details remain below');
 await act(async()=>{view!.unmount();view=create(<DobDetailDialog {...p}/>)});expect(text()).toContain('SYN-SHARED');expect(fetch).not.toHaveBeenCalled();
});
it('keeps unattributable identity positions explicitly unknown',async()=>{
 const d=detail();d.unresolvedReservations={status:'PARTIAL',total:2,attributed:0,unattributed:2,reservations:[],explanation:'Saved evidence cannot attribute these positions.'};
 await act(async()=>{view=create(<DobDetailDialog {...props(d)} initialUnresolvedOpen/>)});expect(text()).toContain('Reservation type and party size unknown');expect(text()).toContain('Synthetic Solo');
});
it('does not turn an unavailable coverage total into zero or a complete-DOB claim',async()=>{
 const d=detail();d.coverage.dobUnknown=null;d.missingGuests=[];d.identifiedMissingCount=0;
 await act(async()=>{view=create(<DobDetailDialog {...props(d)}/>)});expect(text()).toContain('Current DOB coverage is unavailable');expect(text()).not.toContain('Every current in-house guest has a DOB');expect(text()).toContain('unavailable');
});
