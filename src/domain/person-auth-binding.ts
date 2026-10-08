import type {RosterPerson} from "@/domain/tools";

/** Names and access codes are labels, never an authentication-to-person grant. */
export function explicitPersonForAuthUser(people:RosterPerson[],userId:string,userCode?:string){
 const matches=people.filter(person=>person.authUserId===userId);
 const person=matches.length===1&&matches[0].active?matches[0]:null;
 // The code is a legacy consistency guard after ID resolution, never a match key.
 return person&&(!userCode||!person.userCode||person.userCode===userCode)?person:null;
}
