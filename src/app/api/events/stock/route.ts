import {authorizeDataAccess} from '@/server/data-access';
import {getSharedDocument,readSharedDocumentFields} from '@/server/house-store';
import {hasPermission} from '@/config/access/permissions';
import {canReadPurchasingSales} from '@/domain/bar-alcohol-purchasing';
import {APAPACHO_INVENTORY_PROPERTY,inventoryProperty,readBarInventoryStandard} from '@/server/bar-inventory-standard';
import {APAPACHO_PARROT_SUPPLY_CENTER,type ParrotInventorySnapshot} from '@/server/parrot';
import {closedServiceComparison} from '@/server/bar-weekly-sales';
import {shiftBarDate,type BarOrderIndex} from '@/domain/bar-replenishment';
import {operatingDateFor} from '@/domain/operating-day';
import {operatingWeek} from '@/domain/operating-week';
import {eventEnded,currentBrief,type BriefRecord} from '@/domain/event-board';
import {programmingScope} from '@/domain/frontdesk-programming';
import {eventStockGoal,forecastStock} from '@/domain/event-stock';
import type {ToolsState} from '@/domain/tools';

export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
export async function GET(request:Request){
 const auth=await authorizeDataAccess(['EVENTS_VIEW']);
 if('response' in auth)return auth.response;
 const property=inventoryProperty();
 if(property!==APAPACHO_INVENTORY_PROPERTY||auth.profile.frontDeskOnly||!hasPermission(auth.profile,'BAR_STOCK_VIEW')||!canReadPurchasingSales(auth.profile))return reply({error:'Bar inventory and sales access required.'},403);
 try{
  const id=new URL(request.url).searchParams.get('event');
  const doc=await readSharedDocumentFields('tools',['calendarEvents','eventPlans']);
  const state=doc?.state as ToolsState;
  const now=new Date(),date=operatingDateFor(now);
  const events=state.calendarEvents.filter(e=>e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&
   (e.type==='EVENT'||e.type==='ACTIVITY')&&!eventEnded(e)&&(id?e.id===id:e.date<=shiftBarDate(date,14)))
   .sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
  const options=events.map(e=>({id:e.id,title:e.title,date:e.date}));
  if(!events.length)return reply({options});
  const event=events[0],plans=state.eventPlans.filter(p=>p.eventId===event.id);
  if(events.filter(e=>e.id===event.id).length!==1||plans.length!==1||plans[0].status!=='PUBLISHED')return reply({options,error:'Review the published event brief.'});
  const program=await getSharedDocument(programmingScope(event.date));
  const record=(program?.state as {__eventBriefsV1?:Record<string,BriefRecord>})?.__eventBriefsV1?.[event.id];
  if(record&&currentBrief(record).decision?.value==='NO GO')return reply({options,error:'No Go recorded. No stock forecast applies.'});
  const end=shiftBarDate(operatingWeek(date).monday,-1);
  const [inventory,index,standard,week]=await Promise.all([getSharedDocument('parrot-inventory-apapacho'),getSharedDocument('bar-order-index:'+property),readBarInventoryStandard(property),closedServiceComparison(end,now)]);
  const stock=inventory?.state as ParrotInventorySnapshot|undefined;
  const age=now.getTime()-Date.parse(stock?.asOf||'');
  if(!stock?.ok||stock.source!=='parrot'||stock.supplyCenter?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid||
   !stock.items?.length||stock.coverage?.truncated!==false||!(age>=0))return reply({options,error:'Complete Parrot stock is unavailable.'});
  const catalog=index?.state as BarOrderIndex|undefined;
  if(index&&catalog?.schemaVersion!==1)throw Error('Missing recipe index');
  const target=eventStockGoal(event.date,plans[0].successMeasures);
  return reply({options,...forecastStock(target,week,{items:stock.items,asOf:stock.asOf,current:stock.freshness==='LIVE'&&age<=300000},catalog?.recipes||[],standard.state.published?.thresholds||[])});
 }catch{return reply({error:'Event stock unavailable. Check inventory, saved sales and the event brief.'},503)}
}
