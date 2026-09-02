import {cookies} from "next/headers";
import {sessionUser,type StoredUser} from "@/server/house-store";
import {atlasAccessAllowed} from "@/server/atlas-store";

const COOKIE="houseos_session";

export async function currentAtlasUser():Promise<StoredUser|null>{const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return null;return await atlasAccessAllowed(user.id,user.role)?user:null;}

export function atlasUnauthorized(){return Response.json({ok:false,error:"Atlas is private."},{status:403,headers:{"cache-control":"no-store"}});}
