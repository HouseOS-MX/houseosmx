import {cookies} from "next/headers";
import {countUsers,sessionUser} from "@/server/house-store";
export const runtime="nodejs";
const COOKIE="houseos_session";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);return Response.json({authenticated:Boolean(user),user,needsBootstrap:(await countUsers())===0},{headers:{"cache-control":"no-store"}});}
