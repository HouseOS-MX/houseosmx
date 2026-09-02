import {describe,expect,it} from "vitest";
import {preserveCanonicalPeopleIdentity} from "@/domain/people-identity-guard";

describe("People shared-state identity guard",()=>{
 it("preserves established names and permanent codes when an old client omits them",()=>{
  const current={people:[{id:"person-jair",name:"Jair",userCode:"04",active:true}],retiredUserCodes:["03"]};
  const incoming={people:[{id:"person-jair",name:"",active:false}]};
  expect(preserveCanonicalPeopleIdentity(current,incoming)).toEqual({people:[{id:"person-jair",name:"Jair",userCode:"04",active:false}],retiredUserCodes:["03"]});
 });
 it("keeps an established permanent code immutable even if a stale client sends another code",()=>{
  const current={people:[{id:"p1",name:"Kath",userCode:"11",phone:"1",active:true}],retiredUserCodes:[]};
  const incoming={people:[{id:"p1",name:"Kath",userCode:"21",phone:"2",active:true}],retiredUserCodes:[]};
  expect(preserveCanonicalPeopleIdentity(current,incoming)).toEqual({people:[{id:"p1",name:"Kath",userCode:"11",phone:"2",active:true}],retiredUserCodes:[]});
 });
 it("allocates distinct permanent codes to code-less existing and newly-added People",()=>{
  const current={people:[{id:"p04",name:"Jair",userCode:"04"},{id:"p20",name:"Nils",userCode:"20"},{id:"jorge",name:"Jorge"}],retiredUserCodes:["19"]};
  const incoming={people:[{id:"p04",name:"Jair",userCode:"04"},{id:"p20",name:"Nils",userCode:"20"},{id:"jorge",name:"Jorge"},{id:"valentin",name:"Valentin"}],retiredUserCodes:["19"]};
  const guarded=preserveCanonicalPeopleIdentity(current,incoming,{reservedUserCodes:["01","02","03"]}) as typeof incoming;
  expect(guarded.people.find(person=>person.id==="jorge")?.userCode).toBe("21");
  expect(guarded.people.find(person=>person.id==="valentin")?.userCode).toBe("22");
 });
 it("ignores a code supplied by a legacy client for a brand-new Person and assigns the next canonical code",()=>{
  const current={people:[{id:"p20",name:"Nils",userCode:"20"}],retiredUserCodes:[]};
  const incoming={people:[{id:"p20",name:"Nils",userCode:"20"},{id:"new",name:"Michael",userCode:"99"}],retiredUserCodes:[]};
  const guarded=preserveCanonicalPeopleIdentity(current,incoming,{reservedUserCodes:["01","02","03"]}) as typeof incoming;
  expect(guarded.people.find(person=>person.id==="new")?.userCode).toBe("21");
 });
 it("never drops previously retired codes",()=>{
  const current={people:[],retiredUserCodes:["07","08"]};
  const incoming={people:[],retiredUserCodes:["09"]};
  expect(preserveCanonicalPeopleIdentity(current,incoming)).toEqual({people:[],retiredUserCodes:["07","08","09"]});
 });
});
