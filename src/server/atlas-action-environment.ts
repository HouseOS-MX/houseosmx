const ISOLATED_SUPABASE_PROJECT='ibpervapzxpkpxhuownv';

export function atlasActionProjectRef(){
 const raw=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'').trim();
 try{return raw?new URL(raw).hostname.split('.')[0]:null}catch{return null}
}

export function assertAtlasActionEnvironment(){
 if(process.env.NODE_ENV==='test')return{mode:'test' as const,projectRef:null};
 if(!process.env.VERCEL&&process.env.NODE_ENV!=='production')return{mode:'local' as const,projectRef:atlasActionProjectRef()};
 const projectRef=atlasActionProjectRef();
 const isolated=process.env.VERCEL_TARGET_ENV==='houseos-isolated-preview'&&process.env.VERCEL_ENV!=='production'&&projectRef===ISOLATED_SUPABASE_PROJECT;
 if(!isolated)throw new Error('Atlas action execution is disabled outside the isolated House OS acceptance environment.');
 return{mode:'isolated-preview' as const,projectRef};
}

