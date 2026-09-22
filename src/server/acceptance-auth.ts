import {authenticateUserAnyState,countUserSessions,createSession,createUser,destroyUserSessions,listAllUsers,resetUserPin,updateUserProfile,type StoredUser} from "@/server/house-store";
import {getUserAccessAssignment,setUserAccessAssignment} from "@/server/access-assignments";
import {atlasAccessAllowed,setAtlasAccessEnabled} from "@/server/atlas-store";

export const ACCEPTANCE_OWNER_NAME="Atlas Isolated Acceptance Owner";
export const ACCEPTANCE_TARGET_ENV="houseos-isolated-preview";
export const ACCEPTANCE_SUPABASE_PROJECT="ibpervapzxpkpxhuownv";

function supabaseProject(){
  const raw=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim();
  try{return new URL(raw).hostname.split(".")[0]||null}catch{return null}
}

export function acceptanceIsolationState(){
  const hosted=process.env.VERCEL==="1";
  const preview=process.env.VERCEL_ENV==="preview";
  const target=process.env.VERCEL_TARGET_ENV===ACCEPTANCE_TARGET_ENV;
  const project=supabaseProject();
  const isolated=hosted&&preview&&target&&project===ACCEPTANCE_SUPABASE_PROJECT;
  return{isolated,hosted,preview,targetEnvironment:process.env.VERCEL_TARGET_ENV||null,supabaseProject:project,productionEnvironment:process.env.VERCEL_ENV==="production"||process.env.VERCEL_TARGET_ENV==="production",productionSupabase:project!==null&&project!==ACCEPTANCE_SUPABASE_PROJECT};
}

export function acceptanceProvisioningAvailable(){return acceptanceIsolationState().isolated&&process.env.HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED==="true"}
export function isAcceptanceOwner(user:Pick<StoredUser,"displayName"|"role">|null|undefined){return Boolean(user&&user.displayName===ACCEPTANCE_OWNER_NAME&&user.role==="Owner")}

async function fixtureRows(){return(await listAllUsers()).filter(user=>user.displayName===ACCEPTANCE_OWNER_NAME)}
async function requireSingleFixture(){const rows=await fixtureRows();if(rows.length!==1)return null;return rows[0]}

export async function provisionAcceptanceOwner(userCode:string,pin:string){
  if(!acceptanceProvisioningAvailable())throw new Error("Acceptance provisioning is unavailable.");
  const code=userCode.trim();if(!/^\d{2}$/.test(code)||code==="00")throw new Error("A valid two-digit user code is required.");
  if(!/^\d{4}$/.test(pin))throw new Error("A four-digit PIN is required.");
  const existing=await fixtureRows();if(existing.length>1)throw new Error("Acceptance fixture identity is ambiguous.");
  let fixture=existing[0]||null;
  if(fixture&&fixture.userCode!==code)throw new Error("The established acceptance identity uses a different user code.");
  if(!fixture){
    if((await listAllUsers()).some(user=>user.userCode===code))throw new Error("That user code is already assigned.");
    fixture=await createUser(ACCEPTANCE_OWNER_NAME,"Owner",pin,code,{active:false});
  }else{
    await updateUserProfile(fixture.id,{active:false,role:"Owner",displayName:ACCEPTANCE_OWNER_NAME});
    await destroyUserSessions(fixture.id);
    await resetUserPin(fixture.id,pin);
  }
  await setUserAccessAssignment(fixture.id,{permissions:"ROLE_DEFAULT",properties:"ALL"},"ISOLATED ACCEPTANCE PROVISIONING");
  await setAtlasAccessEnabled(fixture.id,false);
  await destroyUserSessions(fixture.id);
  await updateUserProfile(fixture.id,{active:false});
  return{created:existing.length===0};
}

export async function activateAcceptanceOwner(userCode:string,pin:string){
  if(!acceptanceIsolationState().isolated)return null;
  const verified=await authenticateUserAnyState(userCode,pin);if(!isAcceptanceOwner(verified))return null;
  const fixture=await requireSingleFixture();if(!fixture||fixture.id!==verified!.id)return null;
  const assignment=await getUserAccessAssignment(fixture.id);
  if(!assignment||assignment.permissions!=="ROLE_DEFAULT"||assignment.properties!=="ALL")return null;
  await destroyUserSessions(fixture.id);
  const active=await updateUserProfile(fixture.id,{active:true});
  try{await setAtlasAccessEnabled(active.id,true);return{user:active,session:await createSession(active.id)}}catch(error){await updateUserProfile(active.id,{active:false});await setAtlasAccessEnabled(active.id,false).catch(()=>{});await destroyUserSessions(active.id);throw error}
}

export async function disableAcceptanceOwner(user:StoredUser|null|undefined){
  if(!acceptanceIsolationState().isolated||!isAcceptanceOwner(user))return false;
  const fixture=await requireSingleFixture();if(!fixture||fixture.id!==user!.id)return false;
  await updateUserProfile(fixture.id,{active:false});
  await setAtlasAccessEnabled(fixture.id,false);
  await destroyUserSessions(fixture.id);
  return true;
}

export async function acceptanceFixtureStatus(){
  if(!acceptanceIsolationState().isolated)throw new Error("Acceptance fixture status is unavailable.");
  const rows=await fixtureRows();if(rows.length>1)return{exists:true,unambiguous:false,active:false,atlasEnabled:false,sessions:0};
  const fixture=rows[0];return{exists:Boolean(fixture),unambiguous:true,active:Boolean(fixture?.active),atlasEnabled:fixture?await atlasAccessAllowed(fixture.id,fixture.role):false,sessions:fixture?await countUserSessions(fixture.id):0};
}
