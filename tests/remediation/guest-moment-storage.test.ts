import {beforeEach,expect,it,vi} from "vitest";
import type {GuestMomentRecord} from "@/domain/guest-moments";
const db=vi.hoisted(()=>({revision:1,state:{} as Record<string,unknown>,events:[] as unknown[],fail:false,conflict:null as null|(()=>void)}));
vi.mock("@/server/house-store",()=>({
 getSharedDocument:vi.fn(async()=>({state:structuredClone(db.state),revision:db.revision})),
 saveSharedDocument:vi.fn(()=>{throw new Error("Unexpected non-atomic save")}),
 saveSharedDocuments:vi.fn(async(writes:any[],actor:string,events:any[])=>{
  if(db.conflict){const change=db.conflict;db.conflict=null;change();return{ok:false,current:null};}
  if(db.fail)throw new Error("injected event failure");
  if(writes[0].expectedRevision!==db.revision)return{ok:false,current:null};
  db.state=structuredClone(writes[0].state);db.revision++;db.events.push(...events);
  return{ok:true,documents:[{state:db.state,revision:db.revision}]};
 })
}));
import {applyGuestMomentObservation,applyGuestMomentRetentionOptOut,mergeGuestMomentState} from "@/domain/guest-moments";
import {saveGuestMoment,updateGuestMoment} from "@/server/guest-moment-store";
const base:GuestMomentRecord={key:"AUDIT-R:AUDIT-G",kind:"BIRTHDAY",reservationID:"AUDIT-R",guestID:"AUDIT-G",guestName:"Synthetic Guest",birthdayDate:"2026-09-08",operatingDate:"2026-09-06",createdAt:"2026-09-06T00:00:00Z",status:"OBSERVING",observations:[],personalizationRetention:"ALLOWED"};
const observation={id:"GMO-test",sourceFunction:"Management" as const,actor:"Auditor",createdAt:"2026-09-06T00:00:00Z",actualContext:"ALONE" as const,socialContext:"PRIVATE" as const,note:"Quiet greeting"};
const event={propertyId:"test",eventType:"GUEST_MOMENT_OBSERVATION_ADDED",source:"HOUSE_OS",entityType:"RESERVATION",entityId:"AUDIT-R",actor:"Auditor",payload:{}};
const observe=()=>updateGuestMoment(base.key,"Auditor",record=>({record:applyGuestMomentObservation(record,observation),events:[event]}));
beforeEach(()=>{db.revision=1;db.state={[base.key]:structuredClone(base)};db.events=[];db.fail=false;db.conflict=null});
it("commits observation and semantic history together",async()=>{await observe();expect((db.state[base.key] as GuestMomentRecord).observations).toHaveLength(1);expect(db.events).toHaveLength(1)});
it("does not save an observation when its event transaction fails",async()=>{db.fail=true;await expect(observe()).rejects.toThrow("injected event failure");expect(db.state[base.key]).toEqual(base);expect(db.revision).toBe(1);expect(db.events).toHaveLength(0)});
it("retains concurrent observations and emits only the winning attempt event",async()=>{db.conflict=()=>{db.state[base.key]={...base,observations:[{...observation,id:"other"}]};db.revision++};await observe();expect((db.state[base.key] as GuestMomentRecord).observations.map(x=>x.id)).toEqual(["other","GMO-test"]);expect(db.events).toHaveLength(1)});
it("rechecks a privacy opt-out after a conflict",async()=>{db.conflict=()=>{db.state[base.key]=applyGuestMomentRetentionOptOut(base,"Guest");db.revision++};await expect(observe()).rejects.toThrow();expect((db.state[base.key] as GuestMomentRecord).observations).toHaveLength(0);expect(db.events).toHaveLength(0)});
it("atomically saves final moment state with its history",async()=>{db.fail=true;await expect(saveGuestMoment({...base,status:"MISSED"},"Auditor",[event])).rejects.toThrow();expect(db.state[base.key]).toEqual(base)});
it("does not restore erased personalization when merging stale state",()=>{const old={...base,observations:[observation]};const optedOut=applyGuestMomentRetentionOptOut(old,"Guest");const merged=mergeGuestMomentState({[base.key]:optedOut},{[base.key]:old});expect(merged[base.key].observations).toEqual([]);expect(merged[base.key].decision).toBeUndefined();expect(merged[base.key].personalizationRetention).toBe("DO_NOT_RETAIN")});
it("erases prior observations when an opt-out is saved",async()=>{db.state[base.key]={...base,observations:[observation]};await saveGuestMoment(applyGuestMomentRetentionOptOut(base,"Guest"),"Auditor",[event]);expect((db.state[base.key] as GuestMomentRecord).observations).toEqual([])});
