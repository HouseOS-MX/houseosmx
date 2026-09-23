import {acceptanceFixtureStatus,acceptanceIsolationState} from "@/server/acceptance-auth";
export const runtime="nodejs";
const headers={"cache-control":"no-store","x-robots-tag":"noindex, nofollow"};
export async function GET(){const isolation=acceptanceIsolationState();if(!isolation.isolated)return Response.json({ok:false,error:"Not found."},{status:404,headers});try{return Response.json({ok:true,environment:isolation.targetEnvironment,supabaseProject:isolation.supabaseProject,productionEnvironment:false,productionSupabase:false,fixtureSet:await acceptanceFixtureStatus()},{headers})}catch{return Response.json({ok:false,error:"Acceptance fixture status is unavailable."},{status:503,headers})}}
