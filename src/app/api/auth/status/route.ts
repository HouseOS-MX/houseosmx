import {cookies} from "next/headers";
import {countUsers,listUsers,sessionUser} from "@/server/house-store";

export const runtime="nodejs";
const COOKIE="houseos_session";

export async function GET(){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  const users=await listUsers();
  return Response.json({authenticated:Boolean(user),user,needsBootstrap:(await countUsers())===0,users:user?users:users.map(({id,displayName,role})=>({id,displayName,role}))});
}
