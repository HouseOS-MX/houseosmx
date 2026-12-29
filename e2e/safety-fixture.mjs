import {expect} from '@playwright/test';

// These tests create real synthetic incidents in a shared local database. Complete
// the response before later tests sign in. Never suppress the all-Ops listener.
export async function finishSafetyResponse(page,caseId,kind){
 const feed=await page.request.get('/api/ops-safety');
 expect(feed.ok()).toBeTruthy();
 const matches=(await feed.json()).alerts.filter(a=>a.caseId===caseId);
 expect(matches).toHaveLength(1);
 expect(matches[0].kind).toBe(kind);
 for(const action of ['ack','resolve']){
  const saved=await page.request.post('/api/ops-safety',{data:{action,id:matches[0].id,note:'Synthetic response completed.'}});
  expect(saved.ok()).toBeTruthy();
 }
}
