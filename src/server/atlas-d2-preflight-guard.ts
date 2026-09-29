const PREVIEW_REF="ibpervapzxpkpxhuownv";

export function atlasD2PreflightAllowed(env:NodeJS.ProcessEnv=process.env){
  const url=(env.SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL||"").trim();
  return env.VERCEL_ENV==="preview"&&env.HOUSEOS_PREVIEW_ISOLATED==="true"&&env.HOUSEOS_PREVIEW_SUPABASE_REF===PREVIEW_REF&&new URL(url).hostname===`${PREVIEW_REF}.supabase.co`;
}

export function assertAtlasD2PreflightAllowed(env:NodeJS.ProcessEnv=process.env){if(!atlasD2PreflightAllowed(env))throw new Error("D2 provider preflight is restricted to the isolated Preview environment.")}
