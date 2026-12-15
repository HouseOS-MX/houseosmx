import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({session:vi.fn(),profile:vi.fn(),create:vi.fn(),act:vi.fn(),list:vi.fn(),requirements:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.session}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:mocks.profile,permissionDenied:(permission:string)=>Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403})}));
vi.mock("@/server/guest-case-service",async importOriginal=>({PastStayNotConfirmed:(await importOriginal<typeof import('@/server/guest-case-service')>()).PastStayNotConfirmed,GuestCaseFollowUpPending:(await importOriginal<typeof import('@/server/guest-case-service')>()).GuestCaseFollowUpPending,createGuestCase:vi.fn(),actOnGuestCase:vi.fn(),listGuestCases:mocks.list,createGuestConductCase:mocks.create,actOnGuestConductCase:mocks.act}));
vi.mock("@/server/binding-store",()=>({listAllRequirements:mocks.requirements}));
vi.mock("@/server/action-timing",()=>({withActionTiming:(run:()=>unknown)=>run()}));

import {GET as getCases,POST} from "@/app/api/guest-care/route";
const GET=(request=new Request('http://localhost/api/guest-care'))=>getCases(request);
import {actOnGuestCase,GuestCaseFollowUpPending} from '@/server/guest-case-service';
const report={action:"CREATE_CONDUCT",guest:"Synthetic Guest",reservationID:"R-1",offense:"AGGRESSION_OR_THREATS",detail:"Guest threatened another person.",occurredAt:"2026-09-15T06:00:00.000Z",roomId:"ROOM-1",location:"Room 01"};
const post=(body:unknown)=>POST(new Request("http://localhost/api/guest-care",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operationId:"test-action",expectedVersion:0,...body as object})}));
const allow=(...permissions:string[])=>mocks.profile.mockResolvedValue({permissions,properties:["8335835769864192"]});

describe("Guest Conduct & Safety route authorization",()=>{
 it("limits departures to one authorized checkout day without disclosing raw records",async()=>{
  const request=()=>GET(new Request('http://localhost/api/guest-care?checkoutDate=2026-09-12'));
  const day={startDate:'2026-09-09',endDate:'2026-09-12',guestName:'Previous guest',status:'checked_out',email:'private',reservationID:'R-1'};
  const read=vi.fn(async()=>Response.json({success:true,data:[day,{...day,reservationID:'R-2',status:'checked_in'},{...day,reservationID:'R-3',status:'canceled'},{...day,reservationID:'R-4',endDate:'2026-09-13'},{...day,reservationID:'R-5',propertyID:'other'},{...day,reservationID:'R-6'},{...day,reservationID:'R-6',guestName:'Conflict'}]}));
  vi.stubEnv('CLOUDBEDS_API_KEY','synthetic');vi.stubGlobal('fetch',read);
  try{
   expect((await request()).status).toBe(403);
   expect((await post({...report,checkoutDate:day.endDate})).status).toBe(403);
   allow('GUEST_CASE_VIEW','RESERVATION_DETAIL_VIEW','DEPARTURES_VIEW','GUEST_CONDUCT_REPORT');
   expect((await GET(new Request('http://localhost/api/guest-care?checkoutDate=2026-02-31'))).status).toBe(400);
   expect(read).not.toHaveBeenCalled();
   const response=await request();
   expect(response.status,JSON.stringify(await response.clone().json())).toBe(200);
   expect(response.headers.get('cache-control')).toBe('no-store');
   expect((await response.json()).departures).toEqual([{guestName:day.guestName,reservationID:'R-1',checkIn:day.startDate,checkOut:day.endDate}]);
  }finally{vi.unstubAllEnvs();vi.unstubAllGlobals()}
 });

 it('checks view, closure rights, property and version, and attributes a complaint to the signed-in person',async()=>{
  const action={id:'exact-case',action:'CLOSE_GUEST_CASE',outcome:'HANDLED_AT_DESK',note:'Replacement supplied',actorId:'spoofed',actorName:'Unrelated person'};
  allow('GUEST_CASE_CLOSE');expect((await post(action)).status).toBe(403);
  allow('GUEST_CASE_VIEW');expect((await post(action)).status).toBe(403);
  mocks.profile.mockResolvedValue({permissions:['GUEST_CASE_VIEW','GUEST_CASE_CLOSE'],properties:['different']});expect((await post(action)).status).toBe(403);
  allow('GUEST_CASE_VIEW','GUEST_CASE_CLOSE');
  expect((await post({...action,expectedVersion:null})).status).toBe(400);
  expect((await post({...action,outcome:'unspecified'})).status).toBe(400);
  expect(actOnGuestCase).not.toHaveBeenCalled();
  expect((await post(action)).status).toBe(200);
  expect(actOnGuestCase).toHaveBeenCalledWith('exact-case',{type:'CLOSE_GUEST_CASE',outcome:'HANDLED_AT_DESK',note:'Replacement supplied'},{id:'U-1',displayName:'Synthetic Operator'},{operationId:'test-action',expectedVersion:0});
 });
 it('reads the selected case without loading or exposing other cases and requirements',async()=>{
  const row={id:'GI-1',guest:'Same title',status:'OPEN'};
  mocks.list.mockResolvedValue([row,{...row,id:'GI-2'}]);
  const response=await GET(new Request('http://localhost/api/guest-care?caseId=GI-1'));
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({ok:true,propertyId:'8335835769864192',caseRecord:row});
  expect(mocks.requirements).not.toHaveBeenCalled();
 });
 it('refuses missing, ambiguous and unauthorized exact-case reads',async()=>{
  const req=new Request('http://localhost/api/guest-care?caseId=GI-1');
  expect((await GET(req)).status).toBe(404);
  mocks.list.mockResolvedValue([{id:'GI-1'},{id:'GI-1'}]);expect((await GET(req)).status).toBe(409);
  allow('SHIFT_EXECUTION');mocks.list.mockClear();expect((await GET(req)).status).toBe(403);
  mocks.profile.mockResolvedValue({permissions:['GUEST_CASE_VIEW'],properties:['elsewhere']});expect((await GET(req)).status).toBe(403);
  mocks.session.mockResolvedValue(null);expect((await GET(req)).status).toBe(401);expect(mocks.list).not.toHaveBeenCalled();
 });
 beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({id:"U-1",displayName:"Synthetic Operator"});mocks.list.mockResolvedValue([]);mocks.requirements.mockResolvedValue([]);mocks.create.mockResolvedValue({id:"GI-1"});mocks.act.mockResolvedValue({id:"GI-1"});allow("GUEST_CASE_VIEW","GUEST_CONDUCT_REPORT")});
 it("accepts offense-first reporting without trusting client-selected identity or severity",async()=>{const response=await post(report);expect(response.status).toBe(200);expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({offense:"AGGRESSION_OR_THREATS",reservationID:"R-1"}),expect.objectContaining({id:"U-1"}));expect(mocks.create.mock.calls[0][0]).not.toHaveProperty("severity");expect(mocks.create.mock.calls[0][0]).not.toHaveProperty("guest")});
 it("rejects attempts to supply a severity or policy level",async()=>{expect((await post({...report,severity:"low"})).status).toBe(400);expect((await post({...report,policyLevel:1})).status).toBe(400);expect(mocks.create).not.toHaveBeenCalled()});
 it("denies reporting without the bounded conduct permission",async()=>{allow("GUEST_CASE_VIEW","GUEST_CASE_CREATE");expect((await post(report)).status).toBe(403);expect(mocks.create).not.toHaveBeenCalled()});
 it("keeps classification and blacklist review behind separate management permissions",async()=>{allow("GUEST_CASE_VIEW","GUEST_CONDUCT_REPORT");expect((await post({action:"CLASSIFY",id:"GI-1",level:3,reason:"Policy facts"})).status).toBe(403);expect((await post({action:"REFER_BLACKLIST_REVIEW",id:"GI-1",note:"Review"})).status).toBe(403);allow("GUEST_CASE_VIEW","GUEST_CONDUCT_CLASSIFY","GUEST_CONDUCT_BLACKLIST_REVIEW");expect((await post({action:"CLASSIFY",id:"GI-1",level:3,reason:"Policy facts"})).status).toBe(200);expect((await post({action:"REFER_BLACKLIST_REVIEW",id:"GI-1",note:"Review"})).status).toBe(200)});
 it("reports exact conduct capabilities to the signed-in role",async()=>{allow("GUEST_CASE_VIEW","GUEST_CONDUCT_REPORT","GUEST_CONDUCT_EVIDENCE_ADD");const response=await GET(),body=await response.json();expect(body.conductCapabilities).toEqual({report:true,evidence:true,level1:false,finalWarning:false,classify:false,removal:false,blacklistReview:false})});
 it("requires management authority for reclassification and reopening",async()=>{allow("GUEST_CONDUCT_LEVEL1_ACTION");for(const action of ["REOPEN_CASE","RECLASSIFY_CASE"])expect((await post({action,id:"GI-1",note:"Reassessment evidence",category:"Safety",reason:"Reviewed facts",evidenceReference:"Ref 123"})).status).toBe(403);allow("GUEST_CONDUCT_CLASSIFY");expect((await post({action:"REOPEN_CASE",id:"GI-1",note:"Reassessment evidence"})).status).toBe(200);});
 it("uses the current policy level for resolution permission",async()=>{mocks.list.mockResolvedValue([{id:"GI-1",category:"Guest Conduct & Safety",conduct:{policyLevel:3}}]);allow("GUEST_CONDUCT_LEVEL1_ACTION");expect((await post({action:"RESOLVE_CONDUCT",id:"GI-1",note:"Complete response evidence"})).status).toBe(403);allow("GUEST_CONDUCT_REMOVAL_OUTCOME");expect((await post({action:"RESOLVE_CONDUCT",id:"GI-1",note:"Complete response evidence"})).status).toBe(200);});
 it("rejects lifecycle writes without the observed version",async()=>{allow("GUEST_CONDUCT_CLASSIFY");expect((await post({action:"REOPEN_CASE",id:"GI-1",expectedVersion:null})).status).toBe(400);expect(mocks.act).not.toHaveBeenCalled();});
 it('returns a saved-case receipt with explicit pending follow-up instead of a false unsaved claim',async()=>{mocks.create.mockRejectedValueOnce(new GuestCaseFollowUpPending({id:'GI-SAVED'} as never));const response=await post(report);expect(response.status).toBe(202);expect(await response.json()).toMatchObject({ok:false,persisted:true,followUpPending:true,caseRecord:{id:'GI-SAVED'}});});

});
