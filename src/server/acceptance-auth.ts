import {randomInt} from "node:crypto";
import {authenticateUserAnyState,countUserSessions,createSession,createUser,destroyUserSessions,getSharedDocument,listAllUsers,resetUserPin,updateUserProfile,type StoredUser} from "@/server/house-store";
import {getUserAccessAssignment,setUserAccessAssignment} from "@/server/access-assignments";
import {atlasAccessAllowed,setAtlasAccessEnabled} from "@/server/atlas-store";

export const ACCEPTANCE_TARGET_ENV="houseos-isolated-preview";
export const ACCEPTANCE_SUPABASE_PROJECT="ibpervapzxpkpxhuownv";
export const ACCEPTANCE_CONTROL_SCOPE="acceptance-provisioning-v1";

export const ACCEPTANCE_FIXTURES={
  OWNER:{name:"Atlas Isolated Acceptance Owner",role:"Owner",atlasDuringSession:true},
  GM:{name:"Atlas Isolated Acceptance GM",role:"General Manager",atlasDuringSession:true},
  RECEPTION:{name:"Atlas Isolated Acceptance Reception",role:"Reception",atlasDuringSession:false},
  DISABLED_OWNER:{name:"Atlas Isolated Acceptance Disabled Owner",role:"Owner",atlasDuringSession:false},
  ORDINARY:{name:"Atlas Isolated Acceptance Ordinary User",role:"Volunteer",atlasDuringSession:false},
} as const;
export type AcceptanceFixtureKey=keyof typeof ACCEPTANCE_FIXTURES;
export const ACCEPTANCE_OWNER_NAME=ACCEPTANCE_FIXTURES.OWNER.name;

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

export async function acceptanceProvisioningAvailable(){
  if(!acceptanceIsolationState().isolated||process.env.HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED!=="true")return false;
  const control=await getSharedDocument(ACCEPTANCE_CONTROL_SCOPE),state=control?.state as {enabled?:unknown}|undefined;
  return state?.enabled===true;
}

function fixtureDefinition(user:Pick<StoredUser,"displayName"|"role">|null|undefined){
  if(!user)return null;
  const match=Object.entries(ACCEPTANCE_FIXTURES).find(([,definition])=>definition.name===user.displayName&&definition.role===user.role);
  return match?match[0] as AcceptanceFixtureKey:null;
}
export function isAcceptanceFixture(user:Pick<StoredUser,"displayName"|"role">|null|undefined){return fixtureDefinition(user)!==null}
export function isAcceptanceOwner(user:Pick<StoredUser,"displayName"|"role">|null|undefined){return fixtureDefinition(user)==="OWNER"}

async function fixtureRows(){
  const names=new Set<string>(Object.values(ACCEPTANCE_FIXTURES).map(row=>row.name));
  return(await listAllUsers()).filter(user=>names.has(user.displayName));
}
async function requireFixture(key:AcceptanceFixtureKey){
  const definition=ACCEPTANCE_FIXTURES[key],rows=(await fixtureRows()).filter(user=>user.displayName===definition.name);
  return rows.length===1?rows[0]:null;
}
function ephemeralPin(){return String(randomInt(1000,10000))}

async function provisionAcceptanceFixture(key:AcceptanceFixtureKey,all:StoredUser[]){
  const definition=ACCEPTANCE_FIXTURES[key],matches=all.filter(user=>user.displayName===definition.name);
  if(matches.length>1)throw new Error("Acceptance fixture identity is ambiguous.");
  const pin=ephemeralPin();let fixture=matches[0]||null;
  if(!fixture)fixture=await createUser(definition.name,definition.role,pin,undefined,{active:false});
  else{
    await updateUserProfile(fixture.id,{active:false,role:definition.role,displayName:definition.name});
    await destroyUserSessions(fixture.id);
    await resetUserPin(fixture.id,pin);
  }
  await setUserAccessAssignment(fixture.id,{permissions:"ROLE_DEFAULT",properties:"ALL"},"ISOLATED ACCEPTANCE PROVISIONING");
  await setAtlasAccessEnabled(fixture.id,false);
  await destroyUserSessions(fixture.id);
  await updateUserProfile(fixture.id,{active:false});
  return{userCode:fixture.userCode,pin};
}

export async function provisionAcceptanceFixtureSet(){
  if(!await acceptanceProvisioningAvailable())throw new Error("Acceptance provisioning is unavailable.");
  const all=await listAllUsers(),acceptanceNames=new Set<string>(Object.values(ACCEPTANCE_FIXTURES).map(row=>row.name));
  const duplicated=[...acceptanceNames].filter(name=>all.filter(user=>user.displayName===name).length>1);
  if(duplicated.length)throw new Error("Acceptance fixture identity is ambiguous.");
  const credentials=new Map<AcceptanceFixtureKey,{userCode:string;pin:string}>();
  for(const key of Object.keys(ACCEPTANCE_FIXTURES) as AcceptanceFixtureKey[])credentials.set(key,await provisionAcceptanceFixture(key,all));
  return credentials;
}

export async function activateAcceptanceFixture(userCode:string,pin:string){
  if(!acceptanceIsolationState().isolated)return null;
  const verified=await authenticateUserAnyState(userCode,pin),key=fixtureDefinition(verified);if(!verified||!key)return null;
  const fixture=await requireFixture(key);if(!fixture||fixture.id!==verified.id)return null;
  const assignment=await getUserAccessAssignment(fixture.id);
  if(!assignment||assignment.permissions!=="ROLE_DEFAULT"||assignment.properties!=="ALL")return null;
  await destroyUserSessions(fixture.id);
  const active=await updateUserProfile(fixture.id,{active:true});
  try{await setAtlasAccessEnabled(active.id,ACCEPTANCE_FIXTURES[key].atlasDuringSession);return{user:active,session:await createSession(active.id)}}catch(error){await updateUserProfile(active.id,{active:false});await setAtlasAccessEnabled(active.id,false).catch(()=>{});await destroyUserSessions(active.id);throw error}
}

export async function provisionAndActivateAcceptanceFixture(key:AcceptanceFixtureKey){
  if(!await acceptanceProvisioningAvailable())throw new Error("Acceptance provisioning is unavailable.");
  const all=await listAllUsers(),names=Object.values(ACCEPTANCE_FIXTURES).map(row=>row.name);
  const complete=names.every(name=>all.filter(user=>user.displayName===name).length===1);
  const credential=complete?await provisionAcceptanceFixture(key,all):(await provisionAcceptanceFixtureSet()).get(key);
  if(!credential)throw new Error("Acceptance fixture was not provisioned.");
  return activateAcceptanceFixture(credential.userCode,credential.pin);
}

export async function disableAcceptanceFixture(user:StoredUser|null|undefined){
  if(!acceptanceIsolationState().isolated||!isAcceptanceFixture(user))return false;
  const key=fixtureDefinition(user),fixture=key?await requireFixture(key):null;if(!fixture||fixture.id!==user!.id)return false;
  await updateUserProfile(fixture.id,{active:false});
  await setAtlasAccessEnabled(fixture.id,false);
  await destroyUserSessions(fixture.id);
  return true;
}

export async function acceptanceFixtureStatus(){
  if(!acceptanceIsolationState().isolated)throw new Error("Acceptance fixture status is unavailable.");
  const rows=await fixtureRows();
  const fixtures=await Promise.all((Object.entries(ACCEPTANCE_FIXTURES) as Array<[AcceptanceFixtureKey,(typeof ACCEPTANCE_FIXTURES)[AcceptanceFixtureKey]]>).map(async([key,definition])=>{
    const matches=rows.filter(user=>user.displayName===definition.name),fixture=matches[0];
    return{key,exists:matches.length===1,unambiguous:matches.length<=1,role:definition.role,active:matches.length===1&&Boolean(fixture.active),atlasEnabled:matches.length===1?await atlasAccessAllowed(fixture.id,fixture.role):false,sessions:matches.length===1?await countUserSessions(fixture.id):0};
  }));
  return{complete:fixtures.every(row=>row.exists&&row.unambiguous),fixtures,totalSessions:fixtures.reduce((sum,row)=>sum+row.sessions,0)};
}
