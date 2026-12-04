// Compare the application's write handlers against real browser traffic. A
// successful request is a coverage observation; it is not proof of recovery.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const trace = process.argv[2];
if(!trace)throw Error('Pass the release-writes.jsonl from the two-version browser rehearsal');
const traffic=readFileSync(trace,'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
const paths=execFileSync('git',['ls-files','src/app/api'],{encoding:'utf8'}).trim().split(/\r?\n/).filter(p=>p.endsWith('/route.ts'));
const handlers=[];
for(const path of paths){
  const file=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);
  const route=path.slice(7,-9);
  const segments=route.split('/');
  function matches(url) {
    const parts=url.split('/');
    return parts.length===segments.length && segments.every((s,i)=>s.startsWith('[')?Boolean(parts[i]):s===parts[i]);
  }
  const names=new Set();
  for(const node of file.statements){
    if(ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)){
      for(const entry of node.exportClause.elements)names.add(entry.name.text);
    }
    if(!node.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword))continue;
    if(ts.isFunctionDeclaration(node)&&node.name)names.add(node.name.text);
    if(ts.isVariableStatement(node))for(const decl of node.declarationList.declarations)names.add(decl.name.getText(file));
  }
  for(const method of names){
    if(!['POST','PATCH','PUT','DELETE'].includes(method))continue;
    const requests=traffic.filter(e=>e.method===method&&matches(e.path)&&e.document==='old'&&e.server==='candidate');
    const saved=requests.filter(e=>e.status>=200&&e.status<300);
    const repeats=traffic.filter(e=>e.method===method&&matches(e.path)&&Array.isArray(e.changed));
    const differences=repeats.filter(r=>r.changed.length);
    handlers.push({route,method,oldTabAccepted:saved.length,oldTabRejected:requests.length-saved.length,
      repeated:repeats.length,changedByRepeat:differences.length,changedTables:[...new Set(differences.flatMap(r=>r.changed))]});
  }
}
const accepted=handlers.filter(row=>row.oldTabAccepted);
console.log(JSON.stringify({handlerCount:handlers.length,withAcceptedOldTabWrite:accepted.length,
  // Includes auth, integrations and system routes. This is deliberately not a count of staff forms.
  repeatedRequests:handlers.reduce((n,h)=>n+h.repeated,0),changedByRepeat:handlers.reduce((n,h)=>n+h.changedByRepeat,0),
  acceptedRequests:accepted.reduce((total,row)=>total+row.oldTabAccepted,0),handlers},null,2));

if(handlers.some(row=>row.changedByRepeat))process.exitCode=1;
