import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export const branch='preview/front-desk-inspection-continuity';
export const origin='https://houseosmx-git-preview-front-desk-ins-9f21c5-marioaguilar08-9094.vercel.app';
const utf8={encoding:'utf8'};
function git(args,options={}) {return execFileSync('git',args,{...utf8,...options}).trim()}
export function stage(config) {
  if(!['A','B'].includes(config.phase)||!(/^[0-9a-f]{40}$/).test(config.source)) throw Error('Invalid candidate identity');
  if(!/^https:\/\/github.com\/houseosmx\/houseosmx(?:\.git)?$/i.test(git(['remote','get-url','origin']))) throw Error('Unexpected repository');
  const folder=mkdtempSync(join(tmpdir(),'houseos-preview-'));
  const env={...process.env,GIT_INDEX_FILE:join(folder,'index')};
  try {
    git(['fetch','--no-tags','origin','refs/heads/'+branch]);const previous=git(['rev-parse','FETCH_HEAD']);
    git(['read-tree',config.source],{env});
    function add(path,value) {
      const blob=git(['hash-object','-w','--stdin'],{input:value});
      git(['update-index','--add','--cacheinfo','100644,'+blob+','+path],{env});
    }
    const settings=JSON.parse(git(['show',config.source+':vercel.json']));
    settings.git={...settings.git,deploymentEnabled:{[branch]:true}};
    settings.crons=[];
    settings.buildCommand='node scripts/verify-isolated-inspection-build.mjs && '+(settings.buildCommand||'npm run build');
    const marker={key:'X-Inspection-Preview',value:config.run+'-'+config.phase+'-'+config.source};
    settings.headers=[...(settings.headers||[]),...['/api/:path*','/app','/operations/:path*','/tools/:path*'].map(source=>({source,headers:[marker]}))];
    add('vercel.json',JSON.stringify(settings,null,2));
    add('scripts/verify-isolated-inspection-build.mjs',readFileSync(new URL('./build-guard.mjs',import.meta.url)));
    const route='src/app/api/inspection-rehearsal/';
    if(git(['ls-tree',config.source,'--',route.slice(0,-1)])) throw Error('Rehearsal route collides with application');
    add(route+'route.ts',readFileSync(new URL('./fixture-route.ts.template',import.meta.url)));
    add(route+'run.json',JSON.stringify(config));
    add(route+'capacity.ts',config.staffSaves?'export {prepareSyntheticCapacity} from "@/server/capacity-control";':'export async function prepareSyntheticCapacity(_snapshot:unknown,_controls:unknown){throw Error("Staff rehearsal only");}');
    if(config.staffSaves){
      // Only the upstream accounting fixture and a mount for the retained editor are synthetic.
      // Both app versions use the actual closing endpoint, storage, permissions and receipt code.
      const source='src/server/preview-frontdesk-source.ts';
      const original=git(['show',config.source+':'+source]);
      const needle='const config=await readPreviewGuestConfig();';
      if(!original.includes(needle))throw Error('Closing fixture source changed');
      const fixture={enabled:true,runTag:'PR65-CLOSING',operatingDate:config.date,birthdaySource:'READY',frontDeskSource:'READY',
        startedAt:new Date().toISOString(),expiresAt:new Date(config.expires).toISOString()};
      add(source,original.replace(needle,
        'if(process.env.VERCEL_ENV!=="preview"||process.env.HOUSEOS_PREVIEW_ISOLATED!=="true"||process.env.SUPABASE_URL!=="https://wluxojasxylcvqkgiwae.supabase.co"||Date.now()>='+config.expires+')throw Error("Synthetic accounting is unavailable");\n const config=(await readPreviewGuestConfig())||('+JSON.stringify(fixture)+' as const);'));
      const capacity='src/server/capacity-control.ts';
      add(capacity,git(['show',config.source+':'+capacity])+'\nexport {saveReconciled as prepareSyntheticCapacity};\n');
      const closingPage='src/app/tools/inspection-rehearsal-closing/page.tsx';
      if(git(['ls-tree',config.source,'--',closingPage]))throw Error('Duplicate rehearsal mount');
      add(closingPage,'export {default} from "@/components/FrontDeskClosingCapture";');
      const deliveryPage='src/app/tools/inspection-rehearsal-bar/page.tsx';
      if(git(['ls-tree',config.source,'--',deliveryPage]))throw Error('Duplicate rehearsal mount');
      add(deliveryPage,'import {BarReplenishmentPanel} from "@/components/BarReplenishmentPanel";export default function Page(){return <BarReplenishmentPanel sourceAsOf={null}/>;}');
    }
    // Keep CI configuration on the dedicated branch unchanged across rehearsals.
    const workflows=git(['ls-files','.github/workflows'],{env});
    if(workflows) git(['update-index','--force-remove','--stdin'],{env,input:workflows+'\n'});
    if(git(['ls-tree',previous,'--','.github/workflows'])) git(['read-tree','--prefix=.github/workflows/',previous+':.github/workflows'],{env});
    const tree=git(['write-tree'],{env});
    const parents=['-p',previous];if(previous!==config.source)parents.push('-p',config.source);
    const sha=git(['commit-tree',tree,...parents,'-m','Isolated inspection rehearsal '+config.run+' '+config.phase],{env});
    git(['push','origin',sha+':refs/heads/'+branch]);
    return sha;
  } finally {rmSync(folder,{recursive:true,force:true})}
}
