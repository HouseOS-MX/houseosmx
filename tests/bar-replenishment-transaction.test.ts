import {it,expect} from 'vitest';
import {commitBarOrderDocuments,getSharedDocument} from '@/server/house-store';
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
