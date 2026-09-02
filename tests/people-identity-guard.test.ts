import {describe,expect,it} from "vitest";
import {preserveCanonicalPeopleIdentity} from "@/domain/people-identity-guard";

describe("People shared-state identity guard",()=>{
 it("preserves established names and permanent codes when an old client omits them",()=>{
  const current={people:[{id:"person-jair",name:"Jair",userCode:"04",active:true}],retiredUserCodes:["03"]};
  const incoming={people:[{id:"person-jair",name:"",active:false}]};
  expect(preserveCanonicalPeopleIdentity(current,incoming)).toEqual({people:[{id:"person-jair",name:"Jair",userCode:"04",active:false}],retiredUserCodes:["03"]});
 });
 it("allows legitimate non-identity profile changes while keeping identity immutable",()=>{
  const current={people:[{id:"p1",name:"Kath",userCode:"11",phone:"1",active:true}],retiredUserCodes:[]};
  const incoming={people:[{id:"p1",name:"Kath",userCode:"11",phone:"2",active:true}],retiredUserCodes:[]};
  expect(preserveCanonicalPeopleIdentity(current,incoming)).toEqual(incoming);
 });
 it("never drops previously retired codes",()=>{
  const current={people:[],retiredUserCodes:["07","08"]};
  const incoming={people:[],retiredUserCodes:["09"]};
  expect(preserveCanonicalPeopleIdentity(current,incoming)).toEqual({people:[],retiredUserCodes:["07","08","09"]});
 });
});
