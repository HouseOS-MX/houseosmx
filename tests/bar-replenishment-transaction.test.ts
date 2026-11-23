import {it,expect} from 'vitest';
import {commitBarOrderDocuments,commitScheduledBarDraft,getSharedDocument,saveSharedDocument} from '@/server/house-store';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
const property='8335835769864192',indexScope=`bar-order-index:${property}`,scope=`bar-order:${property}:2026-12-01`;
const audit=(id:string)=>({id,occurredAt:'2026-11-30T18:00:00Z',propertyId:property,eventType:'BAR_ORDER_GENERATE',source:'HOUSE_OS',entityType:'BAR_REPLENISHMENT',entityId:'2026-12-01',actor:'Synthetic Bar',payload:{actorUserId:'synthetic-id'}});
it('commits both narrow documents and audit atomically; audit uniqueness failure rolls everything back',async()=>{
 const first=await commitBarOrderDocuments(property,[{scope:indexScope,state:{open:[]},expectedRevision:0},{scope,state:{status:'DRAFT'},expectedRevision:0}],audit('synthetic-bar-audit-atomic'));
 expect(first.ok).toBe(true);const before=await getSharedDocument(scope),index=await getSharedDocument(indexScope);
 await expect(commitBarOrderDocuments(property,[{scope:indexScope,state:{changed:true},expectedRevision:1},{scope,state:{status:'ORDERED'},expectedRevision:1}],audit('synthetic-bar-audit-atomic'))).rejects.toThrow();
 expect(await getSharedDocument(scope)).toEqual(before);expect(await getSharedDocument(indexScope)).toEqual(index);
 expect((await commitBarOrderDocuments(property,[{scope:indexScope,state:{changed:true},expectedRevision:0},{scope,state:{status:'ORDERED'},expectedRevision:1}],audit('synthetic-bar-audit-stale'))).ok).toBe(false);
});
it('cannot use the dedicated adapter to mutate House, Tools, another property or unrelated audit identities',async()=>{
 await expect(commitBarOrderDocuments(property,[{scope:'house',state:{},expectedRevision:0},{scope,state:{},expectedRevision:0}],audit('bad'))).rejects.toThrow('scope');
 await expect(commitBarOrderDocuments('other',[{scope:indexScope,state:{},expectedRevision:0},{scope,state:{},expectedRevision:0}],audit('bad'))).rejects.toThrow('scope');
});
it('atomically saves the automatic draft plus audit, asserts all source revisions and never rewrites its sources',async()=>{
 const target=`bar-order:${property}:2026-12-08`,par=`bar-inventory-standard:${property}`,inventory='parrot-inventory-apapacho';
 for(const s of [par,inventory])await saveSharedDocument(s,{synthetic:true},0,'SYSTEM · Synthetic fixture');
 const sources=await Promise.all([getSharedDocument(indexScope),getSharedDocument(par),getSharedDocument(inventory)]);
 const writes=[{scope:target,state:{status:'DRAFT',synthetic:true},expectedRevision:0},...[indexScope,par,inventory].map((s,i)=>({scope:s,expectedRevision:sources[i]!.revision,assertOnly:true}))];
 const event={...audit('synthetic-automatic-draft-atomic'),eventType:'BAR_ORDER_AUTO_GENERATE',entityId:'2026-12-08',actor:'SYSTEM · Bar weekly draft'};
 await expect(commitScheduledBarDraft(property,writes,event)).rejects.toThrow('Invalid scheduled');
 expect((await withLiveSourceRefresh(property,'PARROT',()=>commitScheduledBarDraft(property,writes,event))).ok).toBe(true);
 const saved=await getSharedDocument(target);expect(saved?.revision).toBe(1);
 expect(await Promise.all([getSharedDocument(indexScope),getSharedDocument(par),getSharedDocument(inventory)])).toEqual(sources);
 await expect(withLiveSourceRefresh(property,'PARROT',()=>commitScheduledBarDraft(property,[{...writes[0],expectedRevision:1,state:{changed:true}},...writes.slice(1)],event))).rejects.toThrow();
 expect(await getSharedDocument(target)).toEqual(saved);
 expect((await withLiveSourceRefresh(property,'PARROT',()=>commitScheduledBarDraft(property,[{...writes[0],expectedRevision:0},...writes.slice(1)],{...event,id:'another-synthetic-cas'}))).ok).toBe(false);
 await expect(withLiveSourceRefresh(property,'PARROT',()=>commitScheduledBarDraft(property,[{...writes[0],scope:'tools'},...writes.slice(1)],event))).rejects.toThrow('Invalid scheduled');
});
