// Local release rehearsal. An old document stays open while its first staff
// write and all following requests go to a separately built candidate.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer, request } from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { createRequire } from 'node:module';
import {repeatWrite} from './repeat-write.mjs';

const old = process.env.HOUSEOS_REHEARSAL_BASELINE;
const candidate = process.cwd();
const db = process.env.HOUSEOS_DB_PATH;
assert(old && resolve(old) !== resolve(candidate), 'Two separately built checkouts are required');
assert(db && dirname(dirname(resolve(db))) === resolve(tmpdir()) && basename(dirname(db)).startsWith('houseos-e2e-'));
const buildId = root => readFileSync(join(root, '.next', 'BUILD_ID'), 'utf8').trim();
assert.notEqual(buildId(old), buildId(candidate), 'Each version must have its own compiled build');
const children = [];
const address = '127.0.0.1';
const port = Number(process.env.HOUSEOS_REHEARSAL_PORT || 3000);
assert(Number.isInteger(port) && port >= 3000 && port <= 60000);
const ports = {old: port + 51, candidate: port + 52};
const sessions = new Map();
const log = join(dirname(db), 'release-writes.jsonl');
console.log('Synthetic release evidence file', log);
let proxy;
function stop() {
  for (const child of children) child.kill();
  proxy?.close();
}
process.once('exit', stop);
process.once('SIGTERM', () => process.exit());
process.once('SIGINT', () => process.exit());
const env = {NODE_ENV:'production', HOUSEOS_E2E:'1', HOUSEOS_DB_PATH:db,
  HOUSEOS_EVIDENCE_PATH:join(dirname(db), 'evidence'), NEXT_TELEMETRY_DISABLED:'1'};
for (const name of ['PATH','SystemRoot','TEMP','TMP','TMPDIR','HOME','USERPROFILE','LOCALAPPDATA','ComSpec','PATHEXT']) {
  if (process.env[name]) env[name] = process.env[name];
}
for (const [phase, root] of [['old',old],['candidate',candidate]]) {
  const next = createRequire(join(root,'package.json')).resolve('next/dist/bin/next');
  const child = spawn(process.execPath,[next,'start','-H',address,'-p',String(ports[phase])],{cwd:root,env,stdio:'inherit',windowsHide:true});
  children.push(child);
  child.on('exit', code => {if (code) process.exit(1);});
  let ready = false;
  for (let attempt=0;attempt<80;attempt++) {
    try { ready = (await fetch('http://'+address+':'+ports[phase]+'/api/health')).ok; } catch {}
    if (ready) break;
    await wait(250);
  }
  assert(ready, phase+' did not start');
}
proxy = createServer((incoming, outgoing) => {
  const path = new URL(incoming.url,'http://127.0.0.1').pathname;
  const document = incoming.headers['sec-fetch-dest'] === 'document';
  const browser = Boolean(incoming.headers['sec-fetch-mode']);
  let id = incoming.headers.cookie?.match(/(?:^|; )rehearsal_context=([a-f0-9-]+)/)?.[1];
  if (document && !sessions.has(id)) {
    id = randomUUID();
    sessions.set(id, { phase:'old', document:'' });
  }
  const session = sessions.get(id);
  if (path === '/__local_rehearsal__/switch') {
    if (!session || incoming.method!=='POST' || incoming.headers['x-synthetic-release-test']!=='draft-sweep') {
      outgoing.writeHead(403);outgoing.end();return;
    }
    session.phase='candidate';
    outgoing.writeHead(204);outgoing.end();return;
  }
  const write = browser && session && path.startsWith('/api/') && !path.startsWith('/api/auth/') &&
    ['POST','PATCH','PUT','DELETE'].includes(incoming.method);
  if (write) session.phase = 'candidate';
  const phase = session?.phase || 'old';
  if (document && session) session.document = phase;
  const documentVersion = session?.document;
  // Keep the original open page's immutable assets available after cutover.
  const asset = path.startsWith('/_next/static/');
  const target = asset && documentVersion ? documentVersion : phase;
  if(write&&process.env.HOUSEOS_REHEARSE_DUPLICATES==='1'){
    void repeatWrite({dbPath:db,port:ports.candidate,incoming}).then(({original,duplicateStatus,changed})=>{
      const evidence={session:id,path,method:incoming.method,document:documentVersion,server:target,status:original.status,duplicateStatus,changed};
      appendFileSync(log,JSON.stringify(evidence)+'\n');
      if(changed?.length){console.error('REPEAT CHANGED STORED DATA',incoming.method,path,changed.join(', '));outgoing.writeHead(500);outgoing.end('Synthetic duplicate changed stored data.');return;}
      outgoing.writeHead(original.status,{...original.headers,'x-local-rehearsal-version':target});outgoing.end(original.bytes);
    }).catch(error=>{console.error('Synthetic replay failed',path,error.message);outgoing.writeHead(500);outgoing.end();});
    return;
  }
  const upstream = request({hostname:address,port:ports[target],path:incoming.url,
    method:incoming.method,headers:incoming.headers}, response => {
    const headers = {...response.headers,'x-local-rehearsal-version':target};
    if (document) headers['set-cookie'] = [...(headers['set-cookie'] || []),
      'rehearsal_context='+id+'; Path=/; HttpOnly; SameSite=Lax'];
    if (write || document) appendFileSync(log, JSON.stringify({
      session:id, path, method:incoming.method, document:documentVersion, server:target, status:response.statusCode,
    })+'\n');
    outgoing.writeHead(response.statusCode,headers);
    response.pipe(outgoing);
  });
  upstream.on('error', () => {if(!outgoing.headersSent) outgoing.writeHead(502);outgoing.end();});
  incoming.pipe(upstream);
});
proxy.listen(port,address);
