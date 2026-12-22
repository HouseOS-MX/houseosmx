import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {appendFileSync, existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import postcss from 'postcss';
import {impact,moduleArea,testFile} from './release-impact.mjs';

// Only known screens with an exercised browser route can take a short path.
// Browser names are constants. Unit paths are validated against the tracked tree.
const screens = [
  ['bar', /^src\/app\/operations\/bar\/(?:page\.tsx|bar-(?:dashboard|week)\.module\.css)$/, ['zz-bar-progress'], 'bar-'],
  ['overview', /^src\/(?:app\/operations\/overview\/(?:page\.tsx|overview\.module\.css)|components\/Overview(?:Attention|CardSlot|KpiStatus|FinancialPulses|OperationalSurface)\.(?:tsx|module\.css))$/, ['zz-overview-activity','zz-overview-attention-layout','zz-house-inventory-map'], 'overview-'],
  ['desk', /^src\/(?:app\/app\/page\.tsx|components\/FrontDesk(?:Announcement|GuestPanels|Today|Command311)\.(?:tsx|module\.css))$/, ['zz-front-desk-announcement','zz-front-desk-guest-panels','zz-front-desk-turnover-sheet','zz-front-desk-room-move-care'], 'front-desk-'],
  ['events', /^src\/app\/(?:operations\/events(?:\/\[id\])?|tools\/events)\/page\.tsx$/, ['zz-event-day-sheet','zz-event-activity-workflow','zz-event-execution-plan','zz-event-debrief','zz-event-notes','zz-event-recurrence-navigation'], 'event-'],
  ['schedule', /^src\/app\/tools\/schedule\/page\.tsx$/, ['zz-schedule-roster','zzz-schedule-handover'], 'schedule-'],
  ['maintenance', /^src\/app\/tools\/maintenance\/(?:page\.tsx|tickets\.module\.css)$/, ['zz-maintenance-assignment-flow','zz-maintenance-assignment-layout'], 'maintenance-'],
  ['reports', /^src\/app\/tools\/reports\/(?:page\.tsx|house-scorecard\/(?:page|report)\.tsx|bar-performance\/page\.tsx|BarDailySummary\.tsx|bar-daily\.module\.css)$/, ['zz-house-scorecard','zz-daily-dob','zz-bar-performance-date-controls','zz-nationality-dates','zz-guest-case-report'], 'report'],
];
const full = {lane:'full', area:'all'};
const small = /^(?:(?:background-|border-)?color|gap|(?:row|column)-gap|(?:padding|margin)(?:-(?:top|right|bottom|left|inline|block))?|border-radius|font-size|font-weight|line-height|letter-spacing)$/;
const layout = /^(?:grid-template-(?:columns|rows)|grid-(?:column|row)|flex(?:-direction|-wrap|-basis)?|align-items|justify-content|(?:min-|max-)?(?:width|height)|text-align|white-space|overflow-wrap|order)$/;
function cssShape(text, wide) {
  const root=postcss.parse(text);
  root.walkDecls(d=>{
    if (d.important || !(small.test(d.prop) || wide && layout.test(d.prop))) return;
    if (!/^[\w#.,% ()-]+$/.test(d.value) || /(?:url|image|expression|attr)\s*\(/i.test(d.value)) return;
    d.value='__value__';
  });
  return root.toString();
}

// Compare every byte outside plain labels and literal class strings. Event
// handlers, expressions, component props, data, imports and attributes stay exact.
function jsxShape(text, wide) {
  const source=ts.createSourceFile('screen.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  if (source.parseDiagnostics.length) throw Error('Invalid JSX');
  const spans=[];
  function walk(node){
    if (ts.isJsxText(node) && ts.isJsxElement(node.parent) &&
        /^(?:h[1-6]|p|span|b|strong|small|label|th|caption)$/.test(node.parent.openingElement.tagName.getText(source)) &&
        node.parent.children.length===1 && /^[\p{L}\p{M} .,:?!·'’-]{1,160}$/u.test(node.text) && node.text.trim())
      spans.push([node.pos,node.end,'__label__']);
    if (wide && ts.isJsxAttribute(node) && node.name.getText(source)==='className' &&
        /^[a-z]+$/.test(node.parent.parent.tagName.getText(source)) && node.initializer &&
        ts.isStringLiteral(node.initializer) && /^[a-zA-Z0-9 _-]+$/.test(node.initializer.text))
      spans.push([node.initializer.getStart(source),node.initializer.end,'"__classes__"']);
    ts.forEachChild(node,walk);
  }
  walk(source);
  for(const [a,b,mask] of spans.reverse()) text=text.slice(0,a)+mask+text.slice(b);
  return text;
}

export function classify(files) {
  try {
    if (!files.length || files.length>4) return full;
    let lane='visual', area;
    for(const {path,before,after} of files){
      const screen=screens.find(([,pattern])=>pattern.test(path));
      if (!screen || (area && area!==screen[0]) || !before || !after ||
          before.includes('\0') || after.includes('\0')) return full;
      area=screen[0];
      const shape=path.endsWith('.css')?cssShape:jsxShape;
      if (shape(before,false)===shape(after,false)) continue;
      if (shape(before,true)!==shape(after,true)) return full;
      lane='layout';
    }
    return {lane,area};
  }catch{return full}
}

const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:4*1024*1024});
export function route(env,read=git,analyse=impact){
  try{
    const {PR_BASE:base,PR_HEAD:head}=env;
    if (env.GITHUB_EVENT_NAME!=='pull_request' || env.GITHUB_BASE_REF!=='house-os-3-11-parity' ||
        env.PR_REPO!==env.GITHUB_REPOSITORY || ![base,head].every(s=>/^[0-9a-f]{40}$/.test(s)) ||
        read('show','-s','--format=%P','HEAD').trim()!==base+' '+head ||
        read('rev-parse','HEAD^{tree}').trim()!==read('rev-parse',head+'^{tree}').trim()) return full;
    const raw=read('diff','--raw','-z','--no-renames',base,'HEAD','--').split('\0');
    if(raw.pop()!=='' || raw.length%2 || raw.length>24) return full;
    const files=[];
    for(let i=0;i<raw.length;i+=2){
      const path=raw[i+1];
      const added=testFile(path) && /^:000000 100644 0+ [a-f0-9]+ A$/.test(raw[i]);
      if(!added && !/^:100644 100644 [a-f0-9]+ [a-f0-9]+ M$/.test(raw[i]))return full;
      if(!screens.some(([,pattern])=>pattern.test(path)) && !moduleArea(path) && !testFile(path))return full;
      const before=added?'':read('show',base+':'+path),after=read('show','HEAD:'+path);
      if(!after.trim()||(!added&&!before.trim())||before.includes('\0')||after.includes('\0'))return full;
      files.push({path,before,after});
    }
    const sources=files.filter(f=>!testFile(f.path));
    if(!sources.length)return full;
    const screensChanged=sources.filter(f=>!moduleArea(f.path));
    const simple=classify(screensChanged);
    if(screensChanged.length && simple.lane==='full')return full;
    const areas=new Set(sources.map(f=>moduleArea(f.path)).filter(Boolean));
    if(simple.area!=='all')areas.add(simple.area);
    const paths=read('ls-files','-z','--','src','tests').split('\0').filter(Boolean);
    const {units,affected}=analyse(files,[...areas],paths,undefined,
      path=>screens.find(([,pattern])=>pattern.test(path))?.[0]);
    if(!units.length || units.length>=paths.filter(testFile).length*0.8)return full;
    let allBrowsers=false;
    for(const file of affected){
      if(file.startsWith('src/server/')||file.startsWith('src/app/api/'))allBrowsers=true;
      if(!file.startsWith('src/app/') || !file.endsWith('/page.tsx'))continue;
      const screen=screens.find(([,pattern])=>pattern.test(file));
      if(!screen)return full;
      areas.add(screen[0]);
    }
    return {lane:sources.every(f=>!moduleArea(f.path))?simple.lane:'affected',
      area:areas.size===1?[...areas][0]:'multi',areas:[...areas],units,allBrowsers};
  }catch(error){console.warn('Using full tests:',error.message);return full}
}

export function plan({lane,area,areas,units,allBrowsers}){
  if(areas){
    const checks=areas.map(area=>plan({lane:lane==='visual'?'visual':'layout',area}));
    if(!areas.length||checks.some(c=>c.lane==='full')||!units?.length||!units.every(testFile))
      return plan(full);
    const browser=new Set(checks.flatMap(c=>c.browser));
    if(areas.includes('bar'))browser.add('e2e/zz-bar-weekly-delivery.spec.mjs');
    if(areas.includes('desk'))browser.add('e2e/zz-front-desk-resolve-readback.spec.mjs');
    if([...browser].some(file=>!existsSync(file)))return plan(full);
    return {lane,area,units,browser:allBrowsers?[]:[...browser].sort()};
  }
  const screen=screens.find(([name])=>name===area);
  if(!screen || !['visual','layout'].includes(lane))return {...full,units:[],browser:[]};
  const browser=new Set([...screen[2],'zz-auth-session-reliability','zz-zoom-quick-actions']);
  if(lane==='layout')for(const suite of ['house-os','retired-navigation','zz-overview-activity',
    'zz-front-desk-guest-panels','zz-house-inventory-map','zz-schedule-roster','zz-maintenance-assignment-flow'])
    browser.add(suite);
  const files=[...browser].map(name=>'e2e/'+name+'.spec.mjs');
  if(files.some(file=>!existsSync(file)))return {...full,units:[],browser:[]};
  return {lane,area,browser:files,units:lane==='visual'?
    ['tests/performance/','access-','authorization','permissions','operating-day','p0-',screen[3]]:[]};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const {lane,area,units,browser}=plan(route(process.env));
  const digest=createHash('sha256').update(JSON.stringify([lane,area,units,browser])).digest('hex');
  const output='lane='+lane+'\nplan='+lane+'-'+area+'\ndigest='+digest+'\nunits='+units.join(' ')+'\nbrowser='+browser.join(' ')+'\n';
  appendFileSync(process.env.GITHUB_OUTPUT, output);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,'Release path **'+lane+'** · '+area+' · '+
    (units.length?units.length+' unit filters including safety tests':'all unit workloads')+' · '+
    (browser.length?browser.length+' browser files':'all browser files')+' plus isolated checks.\n');
  console.log(output);
}
