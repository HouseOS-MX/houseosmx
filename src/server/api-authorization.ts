import {cookies} from "next/headers";
import {sessionUser,type StoredUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from "@/config/access/permissions";

export const deployedPropertyId=()=>process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
type Authorized={user:StoredUser;profile:AccessProfile;response:null};
type Denied={user:null;profile:null;response:Response};

/** Authentication and resolved individual + property authorization precede source access. */
export async function authorizeApi(permissions:readonly Permission[],propertyId=deployedPropertyId()):Promise<Authorized|Denied>{
 const token=(await cookies()).get("houseos_session")?.value;
 const user=await sessionUser(token);
 const deny=(status:number,error:string):Denied=>({user:null,profile:null,response:Response.json({ok:false,error},{status,headers:{"cache-control":"no-store"}})});
 if(!user)return deny(401,"Authentication required.");
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,propertyId))return deny(403,"Property access required.");
 if(!permissions.length||!permissions.some(permission=>hasPermission(profile,permission)))return deny(403,`Permission required: ${permissions.join(" or ")}.`);
 return{user,profile,response:null};
}
