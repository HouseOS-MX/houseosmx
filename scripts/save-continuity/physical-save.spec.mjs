import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {loginSyntheticOwner} from './local-staff-session.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

test.beforeEach(loginSyntheticOwner);

for(const mode of ['room-move','obstruction']){
  test('Physical '+mode+' keeps the saved note and one receipt across a preview cutover',async({page})=>{
    const env={HOUSEOS_E2E:'1',HOUSEOS_DB_PATH:process.env.HOUSEOS_DB_PATH};
    for(const key of ['PATH','SystemRoot','TEMP','TMP','TMPDIR','USERPROFILE','HOME','LOCALAPPDATA','ComSpec','PATHEXT'])
      if(process.env[key])env[key]=process.env[key];
    execFileSync(process.execPath,['node_modules/vite-node/vite-node.mjs','--config','vitest.config.ts',
      'scripts/save-continuity/physical-fixture.ts',mode],{env,timeout:30000,windowsHide:true});
    const fixture=JSON.parse(readFileSync(env.HOUSEOS_DB_PATH+'.physical.json','utf8'));
    const {date,workId,caseId,workRevision,houseRevision}=fixture;
    const initial=await page.goto('/app');
    expect(await initial.headerValue('x-local-rehearsal-version')).toBe('old');
    expect((await page.request.post('/__local_rehearsal__/switch',{headers:{'x-synthetic-release-test':'draft-sweep'}})).status()).toBe(204);
    const note=('Synthetic physical observation '+randomUUID()+' ').repeat(8).trim();
    const submit=async body=>{
      const path=mode==='room-move'?'room-move-reconciliation':'obstruction';
      const response=await page.request.post('/api/housekeeping/'+path,{data:body});
      expect(response.headers()['x-local-rehearsal-version']).toBe('candidate');
      const data=await response.json();
      expect(response.status(),data.error).toBe(200);
      return data;
    };
    const command=mode==='room-move'?{date,workId,caseId,note,operationId:randomUUID(),
      expectedHouseRevision:houseRevision,expectedWorkRevision:workRevision,physicallyConfirmed:true}:
      {date,workId,note,reason:'GUEST_BELONGINGS',action:'REPORT',operationId:randomUUID()};
    const saved=await submit(command);
    const retry=await submit(command);
    expect(retry).toMatchObject({duplicate:true,auditId:saved.auditId});
    await page.reload();
    if(mode==='room-move'){
      const house=await (await page.request.get('/api/shared/house')).json();
      const incident=house.state.guestCases.find(c=>c.id===caseId);
      expect(incident.roomMovePhysicalReconciliations.filter(r=>r.operationId===command.operationId && r.note===note)).toHaveLength(1);
      return;
    }
    expect(retry.obstruction.note).toBe(note);
    const clear={action:'CLEAR',date,workId,caseId:saved.obstruction.id,expectedVersion:saved.obstruction.version,
      note:'Synthetic investigation complete',operationId:randomUUID()};
    const cleared=await submit(clear);
    const confirmed=await submit(clear);
    expect(confirmed).toMatchObject({auditId:cleared.auditId,duplicate:true,obstruction:{status:'CLEARED',clearanceNote:clear.note}});
  });
}
