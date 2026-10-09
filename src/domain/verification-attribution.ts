import type {HumanAttributed} from './human-attribution';
/** Copy an already captured immutable verifier; never look up a legacy name. */
export function verificationAttribution(source:HumanAttributed|undefined,userId?:string,key='verifier'){
 const actor=source?.humanAttribution?.[key];
 return{...(userId||actor?.actorUserId?{verifiedByUserId:userId||actor!.actorUserId}:{}),...(actor?{humanAttribution:{verifiedBy:actor},...(actor.actorPersonId?{verifierPersonId:actor.actorPersonId}:{})}:{})};
}
