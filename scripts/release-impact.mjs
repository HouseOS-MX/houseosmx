import {readFileSync} from 'node:fs';
import {posix} from 'node:path';
import ts from 'typescript';

// Only existing display and reporting modules. Changes to writers, routes,
// credentials, permissions, storage, CI and unclassified files stay full.
const modules = {
  bar: /^src\/domain\/bar-(?:dashboard-day|drink-mix|guest-yield|live-pace|monthly-pace|weekly-pace|night-analysis|performance-comparison|report-daily)\.ts$/,
  overview: /^src\/domain\/(?:business-plan-live|overview-(?:guest-date|kpi-performance|operating-metrics|source-result))\.ts$/,
  desk: /^src\/domain\/front-desk-(?:countries|queue-presentation|daily-brief)\.ts$/,
  schedule: /^src\/domain\/schedule-(?:columns|open-coverage|timed-openings)\.ts$/,
  maintenance: /^src\/domain\/maintenance-(?:log|stage)\.ts$/,
  reports: /^src\/domain\/(?:reporting-period|house-scorecard)\.ts$/,
  events: /^src\/domain\/event-(?:builder-navigation|day-sheet|command-period|performance|average-guest-spend)\.ts$/,
};
const families = {
  bar:/bar-|parrot|drink-counter/, overview:/overview|business-plan|house-condition/,
  desk:/front-desk|guest-|inspection|room-move|turnover|birthday|cloudbeds/,
  schedule:/schedule|roster|handover/, maintenance:/maintenance|repair/,
  reports:/report|scorecard|nationality|daily-dob|bar-performance/, events:/event-|activity|calendar/,
};
const safety=/performance\/|access-|authorization|permissions?|operating-day|p0-|auth|security|privacy|session|isolation|integrity|conflict|preserv|recovery|history|guard|retention|revocation|deletion|idempoten|migration|rollback|redact|policy|role-|inspection|continuity|production|release-/i;
const unit=/^tests\/[A-Za-z0-9._/-]+\.test\.tsx?$/;
export const moduleArea=path=>Object.keys(modules).find(area=>modules[area].test(path));
export const testFile=path=>unit.test(path);

function dependencies(path,text,index,mocks){
  const source=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,false);
  if(source.parseDiagnostics.length)throw Error('Unparsed source: '+path);
  const deps=new Set();
  function add(node,edges=deps){
    if(!node || !ts.isStringLiteralLike(node))throw Error('Dynamic dependency: '+path);
    const id=node.text;
    if(!id.startsWith('@/') && !id.startsWith('.'))return;
    const base=id.startsWith('@/')?posix.join('src',id.slice(2)):posix.join(posix.dirname(path),id);
    const resolved=['.ts','.tsx','/index.ts','/index.tsx',''].map(ext=>base+ext).find(p=>index.has(p));
    if(!resolved)throw Error('Unresolved import: '+id+' in '+path);
    edges.add(resolved);
  }
  function visit(n){
    if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n)) && n.moduleSpecifier){
      // Type-only consumers still count downstream. Siblings sharing only a
      // type have no runtime coupling. The complete build checks their types.
      const clause=n.importClause;
      const types=n.isTypeOnly||clause?.isTypeOnly||(!clause?.name &&
        clause?.namedBindings?.elements?.length && clause.namedBindings.elements.every(e=>e.isTypeOnly));
      add(n.moduleSpecifier,types?mocks:deps);
    }
    if(ts.isImportTypeNode(n))add(n.argument.literal,mocks);
    if(ts.isExternalModuleReference(n))add(n.expression);
    if(ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) &&
       /^(mock|doMock|importActual|importMock)$/.test(n.expression.name.text) &&
       n.expression.expression.getText(source)==='vi')add(n.arguments[0],mocks);
    if(ts.isCallExpression(n) && (n.expression.kind===ts.SyntaxKind.ImportKeyword ||
       (ts.isIdentifier(n.expression) && n.expression.text==='require')))add(n.arguments[0]);
    ts.forEachChild(n,visit);
  }
  visit(source);
  return deps;
}

function closure(seeds,edges){
  const result=new Set(seeds);
  for(const path of result)for(const next of edges.get(path)??[])result.add(next);
  return result;
}

export function impact(changes,areas,paths,read=path=>readFileSync(path,'utf8'),screenArea=()=>undefined){
  const index=new Set(paths), forward=new Map(), reverse=new Map(), tests=new Map();
  const selected=new Set(), before=new Map(changes.map(f=>[f.path,f.before]));
  for(const path of index){
    if(!/\.(?:tsx?|cjs)$/.test(path))continue;
    const text=read(path);
    if(/\.test\.tsx?$/.test(path)){
      if(!unit.test(path))throw Error('Unsupported test path');
      tests.set(path,text);
      // File-based assertions and computed test imports need conservative coverage.
      if(safety.test(path)||/readFile|readdir|globSync/.test(text))selected.add(path);
    }
    let deps;
    const mocks=new Set();
    try{
      deps=dependencies(path,text,index,mocks);
      if(before.get(path))for(const old of dependencies(path,before.get(path),index,mocks))deps.add(old);
    }catch(error){
      if(!unit.test(path))throw error;
      selected.add(path);
      continue;
    }
    forward.set(path,deps);
    for(const dep of [...deps,...mocks]){
      if(!reverse.has(dep))reverse.set(dep,new Set());
      reverse.get(dep).add(path);
    }
  }
  const sources=changes.map(f=>f.path).filter(p=>p.startsWith('src/'));
  const affected=new Set();
  for(const path of sources){
    if(!index.has(path))throw Error('Unknown file');
    const users=closure([path],reverse);
    if(moduleArea(path) && ![...users].some(testFile) && ![...tests.values()].some(t=>t.includes(path)))
      throw Error('No test coverage for '+path);
    for(const user of users)affected.add(user);
  }
  const upstream=closure(sources,forward);
  const covered=new Set(areas);
  for(const path of affected){
    const area=screenArea(path);
    if(area)covered.add(area);
  }
  // Include all transitive consumers, and the tests of each dependency.
  // Expanding every sibling of a shared leaf would include unrelated modules.
  const references=[...affected].filter(p=>p.startsWith('src/')).map(p=>p.replace(/\.tsx?$/,''));
  for(const [path,text] of tests){
    if(affected.has(path)||before.has(path)||[...forward.get(path)??[]].some(dep=>upstream.has(dep)) ||
       [...covered].some(area=>families[area].test(path))||references.some(src=>text.includes(src)))selected.add(path);
  }
  if(!selected.size || ![...selected].some(path=>path.startsWith('tests/performance/')))
    throw Error('Missing workload coverage');
  return {units:[...selected].sort(),affected};
}
