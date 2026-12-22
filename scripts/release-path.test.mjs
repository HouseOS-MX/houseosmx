import test from 'node:test';
import assert from 'node:assert/strict';
import {route,plan,classify} from './release-path.mjs';
import {impact} from './release-impact.mjs';
import {execFileSync} from 'node:child_process';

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
  const analyse=()=>({units:['tests/performance/sample.test.ts'],affected:new Set()});
  const read=(...args)=>args[0]==='ls-files'?'tests/performance/sample.test.ts\0tests/other.test.ts\0':reader()(...args);
  assert.equal(route(env,read,analyse).lane,'visual');
  for(const overrides of [{PR_REPO:'fork'},{GITHUB_EVENT_NAME:'push'},{PR_BASE:''},{GITHUB_BASE_REF:'main'}])
    assert.equal(route({...env,...overrides},read,analyse).lane,'full');
  for(const options of [{tree:base},{parents:head},{mode:':100644 100755 a b M'},
    {mode:':120000 120000 a b M'},{mode:':000000 100644 0 b A'},
    {extra:':100644 100644 a b M\0src/app/api/route.ts\0'}])
    assert.equal(route(env,reader(options),analyse).lane,'full');
  assert.equal(route(env,()=>{throw Error('missing parent')}).lane,'full');
});

const daily='src/domain/bar-report-daily.ts';
const fixture={
  [daily]:"import './helper';",
  'src/domain/helper.ts':"export * from './leaf';",
  'src/domain/leaf.ts':'export const value=1;',
  'src/domain/retired.ts':'export const previous=1;',
  'src/domain/barrel/index.ts':"export * from '@/domain/bar-report-daily';",
  'src/app/tools/reports/page.tsx':"import '@/domain/barrel';",
  'tests/consumer.test.ts':"import('../src/domain/barrel');",
  'tests/dependency.test.ts':"import '@/domain/leaf';",
  'tests/previous.test.ts':"import '@/domain/retired';",
  'tests/permissions.test.ts':'',
  'tests/performance/sample.test.ts':'',
  'tests/unrelated.test.ts':'',
};
const changes=[file(daily,"import './retired';",fixture[daily])];
const sample=(files=fixture)=>impact(changes,['bar'],Object.keys(files),p=>files[p]);
test('follows consumers, barrels, old and new dependencies and mandatory checks',()=>{
  const {units,affected}=sample();
  assert.deepEqual(units,Object.keys(fixture).filter(p=>p.startsWith('tests/')&&!p.includes('unrelated')).sort());
  assert(affected.has('src/app/tools/reports/page.tsx'));
  assert(sample({...fixture,'src/domain/leaf.ts':"import './helper';"}).affected.has(daily));
});
test('missing imports, unknown consumers, absent tests and untrusted filters cannot narrow',()=>{
  for(const code of ["import './unknown';","import(name);","const ="]){
    assert.throws(()=>sample({...fixture,[daily]:code}));
  }
  assert.throws(()=>sample({...fixture,'tests/consumer.test.ts':''}));
  assert.throws(()=>sample({...fixture,'tests/unsafe name.test.ts':''}));
  assert.equal(plan({lane:'affected',areas:['bar'],units:['--help']}).lane,'full');
});
test('verified change includes connected browser screens, new tests and excludes unrelated work',()=>{
  const changed='tests/new.test.ts';
  const files={...fixture,[changed]:'','tests/other.test.ts':''};
  const read=(cmd,arg)=>{
    if(cmd==='ls-files')return Object.keys(files).join('\0')+'\0';
    if(cmd==='diff')return ':100644 100644 a b M\0'+daily+'\0:000000 100644 0 b A\0'+changed+'\0';
    if(cmd==='show'&&arg!=='-s')return arg.endsWith(changed)?'test()':fixture[daily];
    return reader()(cmd,arg);
  };
  const analyse=(changes,areas,paths)=>impact(changes,areas,paths,p=>files[p]);
  const chosen=plan(route(env,read,analyse));
  assert.equal(chosen.lane,'affected');
  assert(chosen.units.includes(changed));
  assert(chosen.browser.includes('e2e/zz-bar-progress.spec.mjs'));
  assert(chosen.browser.includes('e2e/zz-house-scorecard.spec.mjs'));
  assert.equal(route(env,read,()=>({...sample(),affected:['src/app/unknown/page.tsx']})).lane,'full');
  assert.equal(plan(route(env,read,()=>({...sample(),affected:['src/server/x.ts']}))).browser.length,0);
  for(const event of ['push','schedule','workflow_dispatch'])
    assert.deepEqual(plan(route({...env,GITHUB_EVENT_NAME:event},read,analyse)),plan({lane:'full'}));
});

test('real Bar Report graph covers both screens, test files and safety checks',()=>{
  const read=(cmd,...args)=>{
    if(cmd==='diff')return ':100644 100644 a b M\0'+daily+'\0';
    if(cmd==='ls-files')return execFileSync('git',[cmd,...args],{encoding:'utf8'});
    if(cmd==='show'&&args[0]!=='-s')return execFileSync('git',['show','HEAD:'+daily],{encoding:'utf8'});
    return reader()(cmd,...args);
  };
  const result=plan(route(env,read));
  assert.equal(result.lane,'affected');
  assert(result.units.includes('tests/bar-report-daily.test.ts'));
  assert(result.units.some(path=>path.startsWith('tests/performance/')));
  assert(result.units.some(path=>path.includes('permissions')));
  assert(result.browser.includes('e2e/zz-bar-progress.spec.mjs'));
  assert(result.browser.includes('e2e/zz-house-scorecard.spec.mjs'));
});
