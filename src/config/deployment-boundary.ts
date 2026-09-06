/** Enforced containment for the current single-property release. This is not
 * tenant isolation: a second property requires an intentional architecture change. */
export const HOUSEOS_DEPLOYED_PROPERTY="8335835769864192";
export const HOUSEOS_PRODUCTION_DATABASE_REF="ovpcjlrafcvqiholopfd";
type Environment=Record<string,string|undefined>;
export function assertDeploymentBoundary(env:Environment=process.env):void{
 for(const name of ["CLOUDBEDS_PROPERTY_ID","HOUSEOS_PROPERTY_ID"]){
  const value=env[name]?.trim();
  if(value&&value!==HOUSEOS_DEPLOYED_PROPERTY)throw new Error("This House OS build is restricted to its configured single property. Cross-property runtime is not supported.");
 }
 if(env.VERCEL_ENV!=="preview")return;
 if(env.HOUSEOS_PREVIEW_ISOLATED!=="true")throw new Error("Preview access requires explicit isolated storage configuration.");
 const expected=env.HOUSEOS_PREVIEW_SUPABASE_REF?.trim();
 if(!expected||!/^\w[\w-]+$/.test(expected)||expected===HOUSEOS_PRODUCTION_DATABASE_REF)throw new Error("Preview requires a separate Supabase project reference; the production database is forbidden.");
 const urls=[env.SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_URL].map(value=>value?.trim()).filter((value):value is string=>Boolean(value));
 if(!urls.length)throw new Error("Preview managed storage is not configured.");
 for(const value of urls){
  let url:URL;try{url=new URL(value);}catch{throw new Error("Preview database URL is invalid.");}
  if(url.protocol!=="https:"||url.hostname!==`${expected}.supabase.co`||url.port||url.username||url.password||url.pathname!=="/"||url.search||url.hash)throw new Error("Every preview database URL must name the isolated Supabase project, not production.");
 }
 for(const [name,value] of Object.entries(env)){
  if(value?.trim()&&(/^(CLOUDBEDS|PARROT|DIAMO|WHISTLE)_.*(KEY|TOKEN|SECRET)$/.test(name)||name==="OPENAI_API_KEY"))throw new Error("Live integration credentials are forbidden in this isolated preview. Use synthetic test sources instead.");
 }
}
export function assertIntegrationSecretAccess(env:Environment=process.env):void{
 assertDeploymentBoundary(env);
 if(env.VERCEL_ENV==="preview")throw new Error("Integration Vault access is disabled in isolated previews.");
}
