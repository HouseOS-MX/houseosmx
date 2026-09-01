import {getIntegrationSecret} from "@/server/integration-secrets";

const SECRET_NAME="houseos_openai_api_key";

function supabaseConfig(){const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();if(!url||!key)throw new Error("Managed Supabase credentials are required to configure Atlas.");return{url,key,opaque:key.startsWith("sb_secret_")};}

export async function getAtlasOpenAIKey(){const env=process.env.OPENAI_API_KEY?.trim();if(env)return env;return getIntegrationSecret(SECRET_NAME);}

export async function atlasProviderConfigured(){try{return Boolean(await getAtlasOpenAIKey())}catch{return false}}

async function verifyOpenAIKey(apiKey:string){const response=await fetch("https://api.openai.com/v1/models",{method:"GET",cache:"no-store",headers:{Authorization:`Bearer ${apiKey}`}});if(!response.ok)throw new Error("OpenAI rejected this API key. Check the key and try again.");}

export async function setAtlasOpenAIKey(apiKey:string){const clean=apiKey.trim();if(!clean.startsWith("sk-")||clean.length<20)throw new Error("Enter a valid OpenAI API key.");await verifyOpenAIKey(clean);const config=supabaseConfig();const headers:Record<string,string>={apikey:config.key,"content-type":"application/json"};if(!config.opaque)headers.Authorization=`Bearer ${config.key}`;const response=await fetch(`${config.url}/rest/v1/rpc/houseos_set_atlas_openai_key`,{method:"POST",cache:"no-store",headers,body:JSON.stringify({p_secret:clean})});if(!response.ok)throw new Error("House OS could not store the Atlas key in Supabase Vault.");return true;}
