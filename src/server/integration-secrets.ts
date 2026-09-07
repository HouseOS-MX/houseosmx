import {assertIntegrationSecretAccess} from "@/config/deployment-boundary";
const RPC_NAME="houseos_get_integration_secret";

type JsonValue=string|number|boolean|null|JsonValue[]|{[key:string]:JsonValue};

function supabaseConfig(){
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
  const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  if(!url||!key)throw new Error("Managed Supabase credentials are required for integration secrets.");
  return{url,key,opaque:key.startsWith("sb_secret_")};
}

export async function getIntegrationSecret(name:string){
  assertIntegrationSecretAccess();
  const clean=name.trim();if(!clean)throw new Error("Integration secret name is required.");
  const config=supabaseConfig();
  const headers:Record<string,string>={apikey:config.key,"content-type":"application/json"};
  if(!config.opaque)headers.Authorization=`Bearer ${config.key}`;
  const response=await fetch(`${config.url}/rest/v1/rpc/${RPC_NAME}`,{method:"POST",cache:"no-store",headers,body:JSON.stringify({p_name:clean})});
  const text=await response.text();let payload:JsonValue=null;try{payload=text?JSON.parse(text) as JsonValue:null}catch{payload=null}
  if(!response.ok)throw new Error(`Integration secret lookup failed (${response.status}).`);
  if(typeof payload!=="string"||!payload.trim())throw new Error(`Integration secret ${clean} is not configured.`);
  return payload.trim();
}
