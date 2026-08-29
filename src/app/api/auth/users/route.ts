import {cookies} from "next/headers";
import {createUser,listUsers,sessionUser} from "@/server/house-store";
export const runtime="nodejs";
const allowedRoles=["General Manager","Owner","Reception","Cleaning","Bar","Bar Manager","Night Staff","Maintenance","Volunteer"];
async function current(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
export async function GET(){const user=await current();if(!user)return Response.json({error:"Unauthorized"},{status:401});return Response.json({users:await listUsers()});}
export async function POST(request:Request){
  const actor=await current();if(!actor)return Response.json({error:"Unauthorized"},{status:401});
  if(!["General Manager","Owner"].includes(actor.role))return Response.json({error:"Only management can create users."},{status:403});
  const body=await request.json() as {displayName?:string;role?:string;pin?:string};
  if(!allowedRoles.includes(body.role||""))return Response.json({error:"Invalid role."},{status:400});
  try{return Response.json({user:await createUser(body.displayName||"",body.role||"Reception",body.pin||"")});}
  catch(error){return Response.json({error:error instanceof Error?error.message:"Could not create user."},{status:400});}
}
