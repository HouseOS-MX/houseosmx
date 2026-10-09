import type {StoredUser} from "@/server/house-store";
import {canonicalPersonForUser} from "@/server/person-model";

export async function identityAuditFields(actor:StoredUser){
 const person=await canonicalPersonForUser(actor.id);
 return{actorUserId:actor.id,...(person?{actorPersonId:person.id}:{}),actorName:actor.displayName,actorUserCode:actor.userCode,actorRole:actor.role};
}
