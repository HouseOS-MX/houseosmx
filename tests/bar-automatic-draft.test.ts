import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),events:[] as any[],writes:0,loseResponse:false,fail:false,race:'',sales:{startDate:'2026-11-16',endDate:'2026-11-22',confirmedDays:8,requiredDays:8,units:24,asOf:null,warning:'Consumption unavailable; not zero',consumption:'UNAVAILABLE',products:[{name:'Synthetic beer',category:'Beer',quantity:24}],missingDates:[]}}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:vi.fn(async(s:string)=>structuredClone(f.docs.get(s)||null)),
 commitScheduledBarDraft:vi.fn(async(_p:string,writes:any[],event:any)=>{
  if(f.fail)throw Error('Synthetic storage unavailable');
  if(f.race){const d=f.docs.get(f.race);d.revision++;f.race='';}
  if(writes.some(w=>(f.docs.get(w.scope)?.revision||0)!==w.expectedRevision))return{ok:false};
  for(const w of writes.filter(w=>!w.assertOnly))f.docs.set(w.scope,{scope:w.scope,revision:w.expectedRevision+1,state:structuredClone(w.state)});
  f.writes++;f.events.push(event);if(f.loseResponse){f.loseResponse=false;throw Error('Synthetic response lost after commit');}return{ok:true};
 })
}));
vi.mock('@/server/bar-inventory-standard',()=>({APAPACHO_INVENTORY_PROPERTY:'8335835769864192',inventoryProperty:()=>process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192',readBarInventoryStandard:async(p:string)=>{const scope=`bar-inventory-standard:${p}`;return{scope,...structuredClone(f.docs.get(scope))};}}));
vi.mock('@/server/bar-weekly-sales',()=>({savedServiceWeek:vi.fn(async()=>structuredClone(f.sales))}));
import {prepareAutomaticBarDraft,barAutomaticDraftWindow,BAR_DRAFT_LOCAL_TIME} from '@/server/bar-automatic-draft';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
import {APAPACHO_PARROT_SUPPLY_CENTER} from '@/server/parrot';
import {barOrderLines,barLiveDraft} from '@/domain/bar-replenishment';
import {savedServiceWeek} from '@/server/bar-weekly-sales';
const p='8335835769864192',scope=`bar-order:${p}:2026-11-24`,index=`bar-order-index:${p}`,standard=`bar-inventory-standard:${p}`;
const supply={uuid:'synthetic-supply',name:'Synthetic beer',category:'Beer',recipeUnit:'UNIT',presentationToRecipeMultiplier:1,currentCountPresentation:6.67,stockConfirmed:true,presentationName:'bottle',presentationUnit:'UNIT',price:10,priceWithTaxes:10,lastCountDate:null};
const threshold={supplyUuid:supply.uuid,unitLabel:'bottle',ideal:30,minimum:5,supplyId:null,name:'Synthetic beer',updatedAt:'2026-11-22T20:00:00Z'};
const run=()=>withLiveSourceRefresh(p,'PARROT',()=>prepareAutomaticBarDraft());
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-23T13:00:00Z'));vi.stubGlobal('fetch',vi.fn(()=>{throw Error('No provider calls authorized');}));
 f.docs.clear();f.events=[];f.writes=0;f.loseResponse=false;f.fail=false;f.race='';vi.clearAllMocks();
 f.docs.set('parrot-inventory-apapacho',{revision:10,state:{ok:true,source:'parrot',asOf:'2026-11-23T12:59:59Z',freshness:'LIVE',supplyCenter:APAPACHO_PARROT_SUPPLY_CENTER,coverage:{truncated:false},items:[supply]}});
 f.docs.set(standard,{revision:3,state:{published:{status:'PUBLISHED',version:1,thresholds:[threshold]}}});
 f.docs.set(index,{revision:7,state:{schemaVersion:1,open:[{id:'2026-11-17',deliveryDate:'2026-11-17',lines:[{uuid:supply.uuid,unit:'bottle',quantity:20,received:0}]}],receipts:[]}});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
it.each(['2026-11-22T18:00:00Z','2026-11-23T05:59:59Z','2026-11-23T12:59:59Z','2026-11-24T06:00:00Z'])('does not generate outside the Monday 07:00 CDMX gate: %s',async at=>{vi.setSystemTime(new Date(at));expect(BAR_DRAFT_LOCAL_TIME).toBe('07:00');expect(await run()).toEqual({status:'NOT_DUE'});expect(f.writes).toBe(0);});
it('uses CDMX Monday and the next Tuesday across month/year boundaries',()=>{expect(barAutomaticDraftWindow(new Date('2026-11-30T13:00:00Z'))).toMatchObject({date:'2026-11-30',deliveryDate:'2026-12-01'});expect(barAutomaticDraftWindow(new Date('2029-12-31T13:00:00Z'))).toMatchObject({date:'2029-12-31',deliveryDate:'2030-01-01'});});
it('prepares once from the closed prior sales week',async()=>{
 const originals=structuredClone([...f.docs]);expect(await run()).toEqual({status:'PREPARED',deliveryDate:'2026-11-24'});
 const order=f.docs.get(scope).state;expect(order).toMatchObject({status:'DRAFT',calculationBasis:'PARROT_STOCK_TO_PAR',sourceAsOf:'2026-11-23T12:59:59Z',lines:[{current:6.67,par:30,purchaseQuantity:24,outstanding:20,purchaseWarning:null,warnings:[]}],automaticReview:{scheduledFor:'2026-11-23T07:00:00-06:00'},history:[{type:'AUTO_GENERATE',actor:{kind:'SYSTEM',actorName:'SYSTEM · Bar weekly draft'}}]});
 expect(order.history[0].actor).not.toHaveProperty('actorUserId');expect(savedServiceWeek).toHaveBeenCalledExactlyOnceWith('2026-11-22',expect.any(Date));expect(order.sales.units).toBe(24);expect(order.sales.consumption).toBe('UNAVAILABLE');
 for(const [key,value]of originals)expect(f.docs.get(key)).toEqual(value);expect(fetch).not.toHaveBeenCalled();
});
it('reuses one weekly identity across repeated, concurrent and reopening cycles without write churn',async()=>{
 await Promise.all([run(),run(),run()]);expect(f.events).toHaveLength(1);expect(f.writes).toBe(1);const before=structuredClone(f.docs.get(scope));expect(await run()).toMatchObject({status:'ALREADY_PREPARED'});expect(f.docs.get(scope)).toEqual(before);expect(f.writes).toBe(1);
});
it('preserves the original human draft/history/review without adding another automatic review',async()=>{
 const original={id:'2026-11-24',deliveryDate:'2026-11-24',status:'DRAFT',createdAt:'2026-11-22T20:00:00Z',sourceAsOf:'2026-11-22T19:00:00Z',sourceFreshness:'STALE',standardRevision:2,lines:[{uuid:supply.uuid,purchaseQuantity:4}],sales:{units:100},history:[{type:'GENERATE',operationId:'human-original',actor:{actorUserId:'synthetic-manager',actorName:'Synthetic manager'}}]};
 f.docs.set(scope,{revision:4,state:original});await run();const next=f.docs.get(scope).state;expect(next.createdAt).toBe(original.createdAt);expect(next.history[0]).toEqual(original.history[0]);expect(next).toEqual(original);
});
it.each(['ORDERED','PART_RECEIVED','RECEIVED','SHORT_DELIVERY'])('never overwrites or duplicates an existing %s order',async status=>{const original={revision:8,state:{id:'2026-11-24',status,lines:[],history:[]}};f.docs.set(scope,original);expect(await run()).toMatchObject({status:'PLACED_ORDER_PRESERVED'});expect(f.docs.get(scope)).toEqual(original);expect(f.writes).toBe(0);});
it.each(['stale','expired','future','truncated','duplicate','wrongCenter','unavailable'])('fails honestly for %s inventory and can recover at the next normal cycle',async kind=>{
 const d=f.docs.get('parrot-inventory-apapacho'),good=structuredClone(d.state);
 if(kind==='stale')d.state.freshness='STALE';if(kind==='expired')d.state.asOf='2026-11-23T12:54:59Z';if(kind==='future')d.state.asOf='2026-11-23T13:01:00Z';if(kind==='truncated')d.state.coverage.truncated=true;if(kind==='duplicate')d.state.items.push(supply);if(kind==='wrongCenter')d.state.supplyCenter={uuid:'other'};if(kind==='unavailable')d.state.ok=false;
 expect(await run()).toMatchObject({status:'UNAVAILABLE'});expect(f.writes).toBe(0);d.state=good;expect(await run()).toMatchObject({status:'PREPARED'});
});
it.each([index,standard,'parrot-inventory-apapacho'])('uses atomic CAS to reject a changed %s source without partial draft/audit writes',async key=>{f.race=key;expect(await run()).toMatchObject({status:'CONFLICT'});expect(f.docs.has(scope)).toBe(false);expect(f.events).toEqual([]);});
it('does not replay an uncertain committed write; the next scheduled read finds the existing receipt marker',async()=>{f.loseResponse=true;await expect(run()).rejects.toThrow('response lost');expect(f.writes).toBe(1);expect(await run()).toMatchObject({status:'ALREADY_PREPARED'});expect(f.writes).toBe(1);});
it('storage failure is not a successful generation and a later normal cycle may recover',async()=>{f.fail=true;await expect(run()).rejects.toThrow('storage unavailable');expect(f.docs.has(scope)).toBe(false);f.fail=false;expect(await run()).toMatchObject({status:'PREPARED'});});
it('never overwrites a concurrently changed existing draft',async()=>{f.docs.set(scope,{revision:1,state:{id:'2026-11-24',status:'DRAFT',createdAt:'2026-11-22T20:00:00Z',lines:[],history:[]}});f.race=scope;expect(await run()).toMatchObject({status:'ALREADY_PREPARED'});expect(f.docs.get(scope).state.lines).toEqual([]);expect(f.events).toEqual([]);});
it('does not extend an inventory confirmation that expires while reading sales evidence',async()=>{vi.mocked(savedServiceWeek).mockImplementationOnce(async()=>{vi.setSystemTime(new Date('2026-11-23T13:06:00Z'));return structuredClone(f.sales) as any;});expect(await run()).toMatchObject({status:'UNAVAILABLE',reason:'INVENTORY_EXPIRED_DURING_PREPARATION'});expect(f.writes).toBe(0);});
it('requires the existing producer capability and correct property without a new grant',async()=>{expect(await prepareAutomaticBarDraft()).toMatchObject({reason:'PRODUCER_CONTEXT_REQUIRED'});vi.stubEnv('CLOUDBEDS_PROPERTY_ID','other');expect(await run()).toMatchObject({reason:'PRODUCER_CONTEXT_REQUIRED'});expect(f.writes).toBe(0);});
it('keeps missing units and negative stock explicit while missing count dates cannot block valid Parrot balances',()=>{
 const idx=f.docs.get(index).state;expect(barOrderLines([{...supply,currentCountPresentation:-2}], [threshold],'LIVE',idx,'PARROT_STOCK_TO_PAR')[0]).toMatchObject({purchaseQuantity:null,purchaseWarning:'Negative Parrot stock; review before ordering.'});
 expect(barOrderLines([{...supply,presentationName:null,presentationUnit:'MILLILITER'}],[{...threshold,unitLabel:'MILLILITER'}],'LIVE',idx,'PARROT_STOCK_TO_PAR')[0].purchaseQuantity).toBeNull();
 expect(barOrderLines([supply],[threshold],'LIVE',idx)[0].purchaseQuantity).toBe(4);
});
it('subsequent pure draft projections retain full PAR policy and never modify a placed order',async()=>{await run();const order=f.docs.get(scope).state,source={items:[{...supply,currentCountPresentation:8}],thresholds:[threshold],asOf:'2026-11-23T13:05:00Z',freshness:'LIVE' as const,truncated:false,standardRevision:3,index:f.docs.get(index).state,indexRevision:7};expect(barLiveDraft(order,source).lines[0]).toMatchObject({purchaseQuantity:22,outstanding:20});const placed={...order,status:'ORDERED' as const};expect(barLiveDraft(placed,source)).toBe(placed);});
it('reuses confirmed recipe links with the scheduled sales week and keeps the source recipe intact',async()=>{
 const stock=f.docs.get('parrot-inventory-apapacho').state;
 stock.items=[{...supply,supplyId:'S1',category:'Liquor',recipeUnit:'MILLILITER',presentationToRecipeMultiplier:700}];
 const recipe={from:'2026-11-09',name:'Synthetic beer',category:'Beer',ingredients:[{uuid:supply.uuid,supplyId:'S1',unit:'MILLILITER',amount:60}]};
 f.docs.get(index).state.recipes=[recipe];
 expect(await run()).toMatchObject({status:'PREPARED'});
 expect(f.docs.get(scope).state).toMatchObject({lines:[{purchaseQuantity:24,outstanding:20}],sales:{recipes:[recipe]}});
 expect((await import('@/domain/bar-weekly-replacement')).weeklyReplacement(stock.items,[threshold],f.docs.get(scope).state.sales).lines[0]).toMatchObject({soldUnits:1440,purchaseQuantity:3});
 expect(f.docs.get(index).revision).toBe(7);
});
