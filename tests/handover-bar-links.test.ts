import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BAR_CHECKLIST_PROPERTY,barChecklistItems} from '@/domain/bar-checklists';
import {linkedBarChecklist,linkedBarOrder} from '@/domain/handover-bar-links';
import {barChecklistWork,barOrderWork} from '@/server/handover-bar-sources';

const docs=vi.hoisted(()=>new Map<string,unknown>());
vi.mock('@/server/house-store',()=>({
 getSharedDocumentRaw:async(scope:string)=>docs.get(scope),
 readSharedDocumentFields:async(scope:string)=>docs.get(scope),
 readSharedDocumentFieldsMany:async()=>docs,
}));

const property=BAR_CHECKLIST_PROPERTY;
const now='2026-12-30T08:03:00Z'; // 02:03 CDMX, still the Tuesday operating day.
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(now));});
afterEach(()=>{docs.clear();vi.useRealTimers();});

it('links the live operating day to the next unchecked item and clears only a completed phase',async()=>{
 const date='2026-12-29',scope='bar-checklists:'+property+':'+date;
 const history=barChecklistItems.CLOSING.map(({id:itemId},i)=>({
  itemId,phase:'CLOSING',requestedRevision:i,actorUserId:'fixture',actorRole:'Bar',completedBy:'Fixture',completedAt:now,operationId:'fixture-'+i,
 }));
 const save=(n:number)=>docs.set(scope,{scope,revision:n,state:{propertyId:property,version:1,date,history:history.slice(0,n)}});
 save(1);
 const pending=await barChecklistWork();
 expect(pending).toMatchObject([
  {href:'/operations/bar?checklist='+date+'&phase=OPENING',permission:'BAR_VIEW'},
  {href:'/operations/bar?checklist='+date+'&phase=CLOSING',outcome:barChecklistItems.CLOSING[1].instructions},
 ]);
 expect(linkedBarChecklist(pending[1].href!.split('?')[1])).toEqual({date,phase:'CLOSING'});
 save(history.length);
 expect(await barChecklistWork()).toEqual([pending[0]]);
});
it('keeps current review and older outstanding deliveries distinct through partial and final receipts',async()=>{
 const older='2026-12-15',current='2027-01-05';
 const save=(id:string,status:string)=>docs.set('bar-order:'+property+':'+id,{state:{id,deliveryDate:id,createdAt:now,history:[],status}});
 const index=(received:number)=>docs.set('bar-order-index:'+property,{state:{schemaVersion:1,open:received<4?[{id:older,deliveryDate:older,lines:[{quantity:4,received}]}]:[]}});
 index(0);save(current,'DRAFT');save(older,'ORDERED');
 const [draft,ordered]=await barOrderWork();
 expect(draft).toMatchObject({href:'/operations/inventory?delivery='+current,permission:'BAR_STOCK_VIEW'});
 expect(ordered.href).toBe('/operations/inventory?delivery='+older);
 expect(linkedBarOrder(ordered.href!.split('?')[1])).toBe(older);
 index(1);save(older,'PART_RECEIVED');
 expect((await barOrderWork())[1]).toMatchObject({id:ordered.id,href:ordered.href,status:'PART_RECEIVED'});
 index(4);save(older,'RECEIVED');
 expect(await barOrderWork()).toEqual([draft]);
});
it('ignores malformed destinations and non-delivery days',()=>{
 expect(linkedBarOrder('?delivery=2026-12-30')).toBeNull();
 expect(linkedBarOrder('?delivery=2026-02-31')).toBeNull();
 expect(linkedBarChecklist('?checklist=2026-12-29&phase=OTHER')).toBeNull();
 expect(linkedBarChecklist('?checklist=2026-12-99&phase=OPENING')).toBeNull();
});
