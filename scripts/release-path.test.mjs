import test from 'node:test';
import assert from 'node:assert/strict';
import {route,plan,classify} from './release-path.mjs';

const css='src/app/operations/bar/bar-week.module.css';
const page='src/app/operations/bar/page.tsx';
const file=(path,before,after)=>({path,before,after});
const label=file(page,'const a=<h2>Bar</h2>','const a=<h2>Bar sales</h2>');
const style=file(css,'.bar{color:red}', '.bar{color:#345}');
const layout=file(css,'.bar{width:50%}', '.bar{width:60%}');
const classes=file(page,'const a=<div className="a"/>','const a=<div className="b"/>');
const lane=(...files)=>plan(classify(files)).lane;
test('existing color, spacing and plain heading edits use visual checks',()=>{
  assert.equal(lane(label,style,file(css,'.a{gap:4px}', '.a{gap:8px}')),'visual');
});
test('existing layout declarations and literal HTML classes take the broader path',()=>{
  assert.equal(lane(layout,style),'layout');
  assert.equal(lane(classes,label),'layout');
});
for(const [name,change] of [
  ['render logic',file(page,'<p>{cost}</p>','<p>{price}</p>')],
  ['handler',file(page,'<button onClick={save}/>','<button onClick={publish}/>')],
  ['resource API',file(page,'fetch("/api/a")','fetch("/api/b")')],
  ['component props',file(page,'<Widget className="a"/>','<Widget className="b"/>')],
  ['permissions in a page',file(page,'if(admin)return <p>Ok</p>','if(user)return <p>Ok</p>')],
  ['numeric targets',file(page,'<p>10%</p>','<p>5%</p>')],
  ['accessibility',file(page,'<div aria-hidden="true"/>','<div aria-hidden="false"/>')],
  ['global selectors',file(css,'.a{color:red}',':global(body){color:red}')],
  ['visibility',file(css,'.a{display:flex}', '.a{display:none}')],
  ['content insertion',file(css,'.a{color:red}', '.a{color:red;display:none}')],
  ['invalid CSS',file(css,'.a{color:red}', '.a{color:red')],
  ['new page',file(page,'','<p>Bar</p>')],
  ['deleted page',file(page,'<p>Bar</p>','')],
  ['invalid JSX',file(page,'<p>Bar</p>','<p>Bar')],
  ...['vercel.json','src/server/a.ts','src/app/api/route.ts','src/domain/daily.ts','src/app/globals.css',
    'src/app/tools/users/page.tsx','src/app/operations/money/page.tsx','src/app/tools/maintenance/page.tsx',
    '.github/workflows/ci.yml','scripts/release-path.mjs','package-lock.json','unknown.module.css'].map(path=>[path,{...label,path}])
])test(name+' forces full for the entire change',()=>assert.equal(lane(style,change),'full'));

test('unknown, empty and oversized changes are not narrow releases',()=>{
  assert.equal(lane(),'full');
  assert.equal(lane(...Array(5).fill(label)),'full');
  assert.equal(plan({area:'invalid',lane:'visual'}).lane,'full');
});
test('all covered areas have test files, with extra journeys and all unit tests for layout',()=>{
  for(const area of ['bar','desk','overview','reports','schedule','maintenance','events']){
    const small=plan({area,lane:'visual'}),wide=plan({area,lane:'layout'});
    assert.equal(small.lane,'visual');
    assert.equal(wide.lane,'layout');
    assert(small.units.includes('tests/performance/') && small.units.includes('authorization'));
    assert.equal(wide.units.length,0);
    assert(small.browser.length>=3 && small.browser.every(s=>wide.browser.includes(s)));
    assert(wide.browser.includes('e2e/house-os.spec.mjs'));
  }
});
const base='1'.repeat(40),head='2'.repeat(40);
const env={GITHUB_EVENT_NAME:'pull_request',PR_BASE:base,PR_HEAD:head,
  GITHUB_BASE_REF:'house-os-3-11-parity',PR_REPO:'house/os',GITHUB_REPOSITORY:'house/os'};
function reader({parents=base+' '+head,tree=head,mode=':100644 100644 a b M',extra=''}={}){
  return (cmd,arg)=>{
    if(cmd==='rev-parse')return arg.startsWith('HEAD')?tree:head;
    if(cmd==='diff')return mode+'\0'+css+'\0'+extra;
    if(cmd==='show' && arg==='-s')return parents;
    return arg.startsWith(base)?style.before:style.after;
  };
}
test('only an exact two-parent PR with known files uses a faster route',()=>{
  assert.equal(route(env,reader()).lane,'visual');
  for(const overrides of [{PR_REPO:'fork'},{GITHUB_EVENT_NAME:'push'},{PR_BASE:''},{GITHUB_BASE_REF:'main'}])
    assert.equal(route({...env,...overrides},reader()).lane,'full');
  for(const options of [{tree:base},{parents:head},{mode:':100644 100755 a b M'},
    {mode:':120000 120000 a b M'},{mode:':000000 100644 0 b A'},
    {extra:':100644 100644 a b M\0src/app/api/route.ts\0'}])
    assert.equal(route(env,reader(options)).lane,'full');
  assert.equal(route(env,()=>{throw Error('missing parent')}).lane,'full');
});
