// Real separate-process SQLite verification. This helper loads only the local
// store, never provider credentials or the default operator database.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const ts=require('typescript');
if(!process.env.HOUSEOS_DB_PATH)throw Error('Synthetic database path required');
const original=Module._resolveFilename;
Module._resolveFilename=function(request,parent,...rest){if(request.startsWith('@/'))request=path.resolve(__dirname,'../../src',request.slice(2));return original.call(this,request,parent,...rest);};
require.extensions['.ts']=function(module,filename){module._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename);};
const store=require('../../src/server/house-db.ts');
async function main(){
 const [command,name,code,gate]=process.argv.slice(2);
 if(command==='policy'){process.stdout.write(JSON.stringify({nextCode:store.nextUserCode(),state:store.getSharedDocument('tools').state}));return;}
 if(command==='list'){process.stdout.write(JSON.stringify(store.listAllUsers()));return;}
 if(command==='claim'){
  if(gate){fs.writeFileSync(gate+'.'+name,'ready');while(!fs.existsSync(gate))await new Promise(resolve=>setTimeout(resolve,10));}
  try{const user=store.createUser(name,'Reception','4321',code,false);process.stdout.write(JSON.stringify({ok:true,id:user.id,userCode:user.userCode}));}catch(error){process.stdout.write(JSON.stringify({ok:false,error:error.message}));}
 }
}
main().catch(error=>{process.stderr.write(error.message);process.exitCode=1;});
