import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {establishClientSecurity,clearClientSecurity,pauseClientSecurity} from '@/lib/client-security-context';
vi.mock('@/config/properties/apapacho',()=>({apapacho:{rooms:[{id:'SYN-ROOM',name:'Synthetic room'}]}}));
vi.mock('@/config/integrations/cloudbeds-apapacho',()=>({mapCloudbedsUnit:()=>({houseRoomId:'SYN-ROOM',houseRoomNumber:1})}));
import GuestIssueCapture311 from '@/components/GuestIssueCapture311';
let view:ReactTestRenderer,fetcher:ReturnType<typeof vi.fn>,posts:string[];
const source={ok:true,inHouse:[{reservationID:'SYN-R',guestName:'Synthetic Guest',status:'checked_in',checkOut:'2026-11-13',assignedRooms:[{roomID:'SYN-UNIT',roomName:'Synthetic room'}]}]};
const text=(n:any):string=>typeof n==='string'?n:Array.isArray(n)?n.map(text).join(''):n?.children?text(n.children):'';
const button=(name:string)=>view.root.findAllByType('button').find(b=>text(b.props.children)===name)!;
async function fill(conduct=false){await act(async()=>{view=create(<GuestIssueCapture311 initialOpen/>)});await act(async()=>view.root.findAllByType('select')[0].props.onChange({target:{value:'SYN-ROOM'}}));await act(async()=>view.root.findAllByType('select')[1].props.onChange({target:{value:'SYN-R'}}));if(conduct)await act(async()=>view.root.findAllByType('select')[2].props.onChange({target:{value:'Guest Conduct & Safety'}}));await act(async()=>view.root.findByType('textarea').props.onChange({target:{value:'Synthetic facts retained'}}));}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-12T01:55:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const store=new Map<string,string>();vi.stubGlobal('window',{setInterval,clearInterval,localStorage:{getItem:(k:string)=>store.get(k)||null,setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k),key:(n:number)=>[...store.keys()][n]||null,get length(){return store.size}}});establishClientSecurity({id:'SYN-A',role:'Reception'},{permissions:'ALL',properties:'ALL'} as any);posts=[];fetcher=vi.fn(async(url:string,init?:RequestInit)=>{if(init?.method==='POST'){posts.push(String(init.body));return Response.json({ok:true,caseRecord:{id:'SYN-CASE',guest:'Synthetic Guest'}});}return Response.json(url.includes('reservation-context')?{ok:true,guestRequirements:[],customFields:[],notes:[]}:source)});vi.stubGlobal('fetch',fetcher);});
afterEach(async()=>{if(view)await act(async()=>view.unmount());clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals();});
it('shows the saved case with pending follow-up, freezes the original input, then retries identical bytes without false completion',async()=>{
 await fill(true);let fail=true;fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{if(!init?.method)return Response.json(url.includes('reservation-context')?{ok:true,guestRequirements:[],customFields:[],notes:[]}:source);posts.push(String(init.body));if(fail){fail=false;return Response.json({ok:false,persisted:true,followUpPending:true,caseRecord:{id:'SYN-CASE'},error:'Case saved; required audit pending.'},{status:202});}return Response.json({ok:true,caseRecord:{id:'SYN-CASE'}})});
 const occurrence=view.root.findByProps({type:'datetime-local'}).props.value;await act(async()=>button('Log guest case').props.onClick());expect(text(view.toJSON())).toContain('Follow-up pending');expect(text(view.toJSON())).not.toContain('Required follow-up confirmed');expect(view.root.findByType('fieldset').props.disabled).toBe(true);expect(view.root.findByType('textarea').props.value).toBe('Synthetic facts retained');expect(view.root.findByProps({type:'datetime-local'}).props.value).toBe(occurrence);
 await act(async()=>button('Close / keep draft').props.onClick());await act(async()=>button('+ Guest complaint / request').props.onClick());expect(view.root.findByType('textarea').props.value).toBe('Synthetic facts retained');await act(async()=>button('Retry required follow-up').props.onClick());expect(posts).toHaveLength(2);expect(posts[1]).toBe(posts[0]);expect(text(view.toJSON())).toContain('Required follow-up confirmed');expect(view.root.findByType('a').props.href).toBe('/operations/guest-care?case=SYN-CASE&timeline=open');
});
it('lost response retains one request identity and prevents same-frame double-submit',async()=>{
 await fill();let reject!:(e:Error)=>void;fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method==='POST'){posts.push(String(init.body));return new Promise((_resolve,r)=>reject=r);}return Response.json(source)});
 await act(async()=>{const save=button('Log guest case');save.props.onClick();save.props.onClick();});expect(posts).toHaveLength(1);await act(async()=>reject(new Error('Synthetic response lost')));expect(text(view.toJSON())).toContain('may already be saved');fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{posts.push(String(init?.body));return Response.json({ok:true,caseRecord:{id:'SYN-CASE'}})});await act(async()=>button('Retry same submission').props.onClick());expect(posts[1]).toBe(posts[0]);expect(JSON.parse(posts[0]).requestId).toMatch(/^[a-f0-9-]{36}$/);
});
it('a different account cannot inherit the draft or a late saved-case response',async()=>{
 await fill();let finish!:(r:Response)=>void;fetcher.mockImplementation(async(_u:string,init?:RequestInit)=>init?.method==='POST'?new Promise<Response>(r=>finish=r):Response.json(source));await act(async()=>button('Log guest case').props.onClick());await act(async()=>establishClientSecurity({id:'SYN-B',role:'Reception'},{permissions:'ALL',properties:'ALL'} as any));await act(async()=>finish(Response.json({ok:true,caseRecord:{id:'SYN-CASE',guest:'Old private guest'}})));expect(view.root.findByType('textarea').props.value).toBe('');expect(text(view.toJSON())).not.toContain('SYN-CASE');expect(text(view.toJSON())).not.toContain('Old private guest');
});
it('temporary verification pause retains the draft and blocks a new POST',async()=>{await fill();await act(async()=>pauseClientSecurity());await act(async()=>button('Log guest case').props.onClick());expect(posts).toHaveLength(0);expect(view.root.findByType('textarea').props.value).toBe('Synthetic facts retained');expect(text(view.toJSON())).toContain('verification is required');});

it("reopens the previous-stay selector after an explicit first-attempt rejection without losing notes",async()=>{
 const departures=[{guestName:"Former guest",reservationID:"SYN-OLD",checkIn:"2026-11-07",checkOut:"2026-11-10"}];
 fetcher.mockImplementation(async(url:string,init?:RequestInit)=>init?.method==="POST"?Response.json({ok:false,stayRejected:true,error:"Recheck this stay."},{status:422}):Response.json(url.includes("checkoutDate=")?{ok:true,departures}:source));
 await act(async()=>{view=create(<GuestIssueCapture311 initialOpen/>)});
 await act(async()=>button("Checked out").props.onClick());
 await act(async()=>view.root.findByType('input').props.onChange({target:{value:"2026-11-10"}}));
 await act(async()=>view.root.findAllByType('select')[0].props.onChange({target:{value:'SYN-OLD'}}));
 await act(async()=>view.root.findByType('textarea').props.onChange({target:{value:'Keep these facts'}}));
 await act(async()=>button('Log guest case').props.onClick());
 expect(view.root.findByType('fieldset').props.disabled).toBe(false);
 expect(view.root.findByType('textarea').props.value).toBe('Keep these facts');
 expect(text(view.root)).toContain('Recheck this stay.');
 expect(button('Log guest case').props.disabled).toBe(true);
});

it('raises immediately without a room or reservation, recovers lost receipt and files a linked case with two independent times',async()=>{
 const ss=new Map<string,string>();vi.stubGlobal("sessionStorage",{getItem:(k:string)=>ss.get(k),setItem:(k:string,v:string)=>ss.set(k,v),removeItem:(k:string)=>ss.delete(k)});
 const alertId="SA-"+'3'.repeat(32);
 let first=true;
 fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
  if(init?.method==="POST"){
   posts.push(String(init.body));
   if(url.includes('ops-safety')){
    if(first){first=false;throw Error("Lost response");}
    return Response.json({ok:true,alert:{id:alertId}});
   }
   return Response.json({ok:true,caseRecord:{id:'SYN-CASE'}});
  }
  return Response.json(url.includes('reservation-context')?{ok:true,guestRequirements:[],customFields:[],notes:[]}:source);
 });
 await act(async()=>{view=create(<GuestIssueCapture311 initialOpen/>)});
 await act(async()=>button("Yes").props.onClick());
 await act(async()=>button('Alert all Ops now').props.onClick());
 expect(posts).toHaveLength(1);
 expect(JSON.parse(posts[0])).toMatchObject({action:"raise",kind:"Safety"});
 expect(JSON.parse(posts[0]).roomId).toBeUndefined();
 expect(text(view.toJSON())).toContain("Lost response");
 await act(async()=>view.unmount());await act(async()=>{view=create(<GuestIssueCapture311 initialOpen/>)});
 await act(async()=>button('Retry Ops alert').props.onClick());
 expect(posts[1]).toBe(posts[0]);
 expect(text(view.toJSON())).toContain("Ops alert recorded.");
 await act(async()=>view.root.findAllByType('select')[0].props.onChange({target:{value:'SYN-ROOM'}}));
 await act(async()=>view.root.findAllByType('select')[1].props.onChange({target:{value:'SYN-R'}}));
 await act(async()=>view.root.findAllByType('select')[2].props.onChange({target:{value:'Guest Conduct & Safety'}}));
 await act(async()=>view.root.findAllByType('select')[3].props.onChange({target:{value:'AGGRESSION_OR_THREATS'}}));
 await act(async()=>view.root.findByType('textarea').props.onChange({target:{value:'Synthetic threats'}}));
 await act(async()=>view.root.findByProps({type:'datetime-local'}).props.onChange({target:{value:'2026-11-11T03:12'}}));
 await act(async()=>view.root.findByProps({'aria-label':'First report accuracy'}).findAllByType('button')[1].props.onClick());
 await act(async()=>view.root.findAllByProps({type:'datetime-local'})[1].props.onChange({target:{value:'2026-11-11T03:00'}}));
 expect(button('Log guest case').props.disabled).toBe(true);
 expect(text(view.toJSON())).toContain("First contact precedes");
 await act(async()=>view.root.findAllByProps({type:'datetime-local'})[1].props.onChange({target:{value:'2026-11-11T03:30'}}));
 expect(button('Log guest case').props.disabled).toBe(false);
 await act(async()=>view.root.findByProps({'aria-label':'Incident time accuracy'}).findAllByType('button')[2].props.onClick());
 await act(async()=>button('Log guest case').props.onClick());
 expect(posts).toHaveLength(3);
 expect(JSON.parse(posts[2])).toMatchObject({action:"CREATE_CONDUCT",occurredAt:"2026-11-11T09:12:00.000Z",intake:{risk:"yes",alertId,happened:{precision:"estimated",at:"2026-11-11T09:12:00.000Z"},received:{precision:"exact",at:"2026-11-11T09:30:00.000Z"}}});
 expect(JSON.parse(posts[2]).requestId).toMatch(/^[a-f0-9-]{36}$/);
 expect(ss.size).toBe(0);
});

it('does not imply a filing time is the incident time and does not let No veto Level 3',async()=>{
 await fill(true);
 await act(async()=>button("No").props.onClick());
 expect(button('Alert all Ops now')).toBeUndefined();
 await act(async()=>view.root.findAllByType('select')[3].props.onChange({target:{value:'AGGRESSION_OR_THREATS'}}));
 expect(button('Alert all Ops now')).toBeTruthy();
 await act(async()=>button('Log guest case').props.onClick());
 expect(JSON.parse(posts[0])).toMatchObject({action:"CREATE_CONDUCT",occurredAt:"",intake:{risk:"no",happened:{precision:"unknown"},received:{precision:"unknown"}}});
});
