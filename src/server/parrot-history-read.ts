import {createHash} from 'node:crypto';

type ArchiveOrderRow={service_date:string;parrot_order_uuid:string;status:string;total:number|string|null;total_discounts:number|string|null;customers_count:number|null;finished_at:string|null;created_at:string|null;gross_total:number|string|null;store_uuid?:string|null};
type ArchiveItemRow={addons?:unknown;service_date:string;parrot_item_uuid:string;parrot_order_uuid:string;item_status:string;quantity:number|string|null;total:number|string|null;item_name?:string;category_name?:string|null;created_at?:string|null;currency_code?:string|null};
type ArchiveSyncRow={id:number;sync_date:string;completed_at:string|null;orders_seen:number;items_seen:number};

export type ArchivedParrotDay={
  date:string;
  revenue:number;
  grossSales:number;
  discounts:number;
  orders:number;
  itemsSold:number;
  averageOrder:number;
  customers:number;
  orderRows:number;
  itemRows:number;
  lastSyncAt:string|null;
  hourlyRevenue:Array<{hour:number;revenue:number}>;
  revenueThrough:(localTime:string)=>number;
  // Optional server-only detail, certified by the same counts and sync fence.
  itemDetail?:{orders:Record<string,unknown>[];items:Record<string,unknown>[]};
};

function config(){
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
  const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  if(!url||!key)throw new Error("Managed Supabase archive is not configured.");
  return{url,key,opaque:key.startsWith("sb_secret_")};
}

async function request<T>(path:string,settings?:ReturnType<typeof config>):Promise<T[]>{
  const {url,key,opaque}=settings??config();
  const rows:T[]=[];let expectedTotal:number|undefined;
  for(let page=0;page<1000;page++){
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),5000);
  try{
    const headers:Record<string,string>={apikey:key,accept:"application/json",Prefer:"count=exact"};if(!opaque)headers.Authorization=`Bearer ${key}`;
    const response=await fetch(`${url}/rest/v1/${path}&limit=500&offset=${rows.length}`,{cache:"no-store",signal:controller.signal,headers});
    const text=await response.text();let data:unknown=null;try{data=text?JSON.parse(text):null}catch{data=text}
    if(!response.ok){const row=data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:null;throw new Error(typeof row?.message==="string"?row.message:`Supabase archive request failed (${response.status}).`)}
    const totalText=response.headers.get("content-range")?.split("/")[1];
    const total=totalText&&/^\d+$/.test(totalText)?Number(totalText):NaN;
    if(!Array.isArray(data)||!Number.isSafeInteger(total)||total<0)throw new Error("Parrot archive coverage could not be established.");
    if(expectedTotal!==undefined&&expectedTotal!==total)throw new Error("Parrot archive changed during pagination. Retry the report.");
    expectedTotal=total;rows.push(...data as T[]);
    if(rows.length===total)return rows;
    if(!data.length||rows.length>total)throw new Error("Parrot archive pagination is incomplete.");
  }finally{clearTimeout(timer)}
  }
  throw new Error("Parrot archive pagination exceeded its safety limit.");
}

async function countRangeRows(table:'parrot_orders_history'|'parrot_order_items_history',start:string,end:string,settings:ReturnType<typeof config>):Promise<number>{
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),5000);
 try{
  const headers:Record<string,string>={apikey:settings.key,accept:'application/json',Prefer:'count=exact'};if(!settings.opaque)headers.Authorization=`Bearer ${settings.key}`;
  const response=await fetch(`${settings.url}/rest/v1/${table}?select=service_date&service_date=gte.${encodeURIComponent(start)}&service_date=lte.${encodeURIComponent(end)}&limit=0`,{method:'HEAD',cache:'no-store',signal:controller.signal,headers});
  if(!response.ok)throw new Error(`Supabase archive count request failed (${response.status}).`);
  const totalText=response.headers.get('content-range')?.split('/')[1];
  const total=totalText&&/^\d+$/.test(totalText)?Number(totalText):NaN;
  if(!Number.isSafeInteger(total)||total<0)throw new Error('Parrot archive coverage could not be established.');
  return total;
 }finally{clearTimeout(timer)}
}

const numeric=(value:number|string|null|undefined)=>{const n=Number(value??0);return Number.isFinite(n)?n:0};
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const mexicoFormatter=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
const mexicoTime=(value:string|null)=>{if(!value)return null;const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return null;return mexicoFormatter.format(parsed)};

type ArchiveRead={days:Map<string,ArchivedParrotDay>;fence:string};
const archiveInFlight=new Map<string,Promise<ArchiveRead>>();
const overviewArchiveInFlight=new Map<string,Promise<Map<string,ArchivedParrotDay>>>();
const confirmedArchives=new Map<string,{fence:string;days:Map<string,ArchivedParrotDay>;orders:number;items:number}>();
const MAX_CONFIRMED_ARCHIVES=4;
const cloneDays=(days:Map<string,ArchivedParrotDay>)=>new Map([...days].map(([date,day])=>[date,{...day,hourlyRevenue:day.hourlyRevenue.map(point=>({...point}))}]));
const syncPath=(start:string,end:string)=>`parrot_history_sync_runs?select=id,sync_date,completed_at,orders_seen,items_seen&sync_date=gte.${encodeURIComponent(start)}&sync_date=lte.${encodeURIComponent(end)}&status=eq.SUCCESS&order=sync_date.asc,completed_at.desc,id.desc`;

/** Overview may reuse certified aggregates, never a response, timestamp or incomplete read. */
export async function getArchivedParrotDays(startDate:string,endDate:string,includeItemDetail=false,options:{reuseConfirmed?:boolean}={}):Promise<Map<string,ArchivedParrotDay>>{
 if(startDate>endDate)return new Map();
 const reuse=options.reuseConfirmed===true&&!includeItemDetail;
 // A process may serve only the configuration that produced these aggregates.
 // Keep credentials out of map keys, logs and returned data.
 const settings=config();
 const scope=createHash('sha256').update(JSON.stringify([settings.url,settings.key,process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'])).digest('hex');
 const key=`${scope}:${startDate}:${endDate}:${includeItemDetail}`;
 if(!reuse)return (await sharedArchiveRead(key,startDate,endDate,includeItemDetail,settings)).days;
 let pending=overviewArchiveInFlight.get(key);
 if(!pending){pending=loadRevalidatedArchive(key,startDate,endDate,settings);overviewArchiveInFlight.set(key,pending);}
 try{return cloneDays(await pending)}finally{if(overviewArchiveInFlight.get(key)===pending)overviewArchiveInFlight.delete(key)}
}

async function sharedArchiveRead(key:string,start:string,end:string,details:boolean,settings:ReturnType<typeof config>,verifiedSyncRows?:ArchiveSyncRow[]):Promise<ArchiveRead>{
 let pending=archiveInFlight.get(key);
 if(!pending){pending=(async()=>{let fence='';const days=await loadArchivedParrotDays(start,end,details,verifiedSyncRows,settings,rows=>{fence=JSON.stringify(rows)});return{days,fence}})();archiveInFlight.set(key,pending);}
 try{return await pending}finally{if(archiveInFlight.get(key)===pending)archiveInFlight.delete(key)}
}

async function loadRevalidatedArchive(key:string,startDate:string,endDate:string,settings:ReturnType<typeof config>):Promise<Map<string,ArchivedParrotDay>>{
 if(startDate>endDate)return new Map();
 try{
  const cached=confirmedArchives.get(key);
  const before=cached?await request<ArchiveSyncRow>(syncPath(startDate,endDate),settings):undefined;
  if(cached&&cached.fence===JSON.stringify(before)){
   // Another date's canonical sync can move UUIDs out of this range without
   // changing its receipts. Check actual range membership, not a global max ID.
   const [orders,items]=await Promise.all([countRangeRows('parrot_orders_history',startDate,endDate,settings),countRangeRows('parrot_order_items_history',startDate,endDate,settings)]);
   if(orders===cached.orders&&items===cached.items){
    const after=await request<ArchiveSyncRow>(syncPath(startDate,endDate),settings);
    if(JSON.stringify(after)!==cached.fence)throw new Error('Parrot archive sync changed during the report. Retry the report.');
    confirmedArchives.delete(key);confirmedArchives.set(key,cached);
    return cached.days;
   }
  }
  confirmedArchives.delete(key);
  const {days,fence}=await sharedArchiveRead(key,startDate,endDate,false,settings,before);
  const count=(Date.parse(endDate)-Date.parse(startDate))/86_400_000+1;
  if(Number.isInteger(count)&&count>0&&count<=62&&days.size===count&&Array.from({length:count},(_,index)=>new Date(Date.parse(startDate)+index*86_400_000).toISOString().slice(0,10)).every(date=>days.has(date)&&Date.parse(days.get(date)!.lastSyncAt!)<=Date.now())){
   const receipts=new Map<string,ArchiveSyncRow>();for(const row of JSON.parse(fence) as ArchiveSyncRow[])if(!receipts.has(row.sync_date))receipts.set(row.sync_date,row);
   confirmedArchives.set(key,{fence,days:cloneDays(days),orders:[...receipts.values()].reduce((sum,row)=>sum+row.orders_seen,0),items:[...receipts.values()].reduce((sum,row)=>sum+row.items_seen,0)});
   while(confirmedArchives.size>MAX_CONFIRMED_ARCHIVES)confirmedArchives.delete(confirmedArchives.keys().next().value!);
  }
  return days;
 }catch(error){confirmedArchives.delete(key);throw error;}
}

async function loadArchivedParrotDays(startDate:string,endDate:string,includeItemDetail:boolean,verifiedSyncRows?:ArchiveSyncRow[],settings?:ReturnType<typeof config>,onValidatedSync?:(rows:ArchiveSyncRow[])=>void):Promise<Map<string,ArchivedParrotDay>>{
  if(startDate>endDate)return new Map();
  const range=`service_date=gte.${encodeURIComponent(startDate)}&service_date=lte.${encodeURIComponent(endDate)}`;
  const syncRange=`sync_date=gte.${encodeURIComponent(startDate)}&sync_date=lte.${encodeURIComponent(endDate)}`;
  const [syncRows,orders,items]=await Promise.all([
    verifiedSyncRows?Promise.resolve(verifiedSyncRows):request<ArchiveSyncRow>(`parrot_history_sync_runs?select=id,sync_date,completed_at,orders_seen,items_seen&${syncRange}&status=eq.SUCCESS&order=sync_date.asc,completed_at.desc,id.desc`,settings),
    request<ArchiveOrderRow>(`parrot_orders_history?select=service_date,parrot_order_uuid,status,total,total_discounts,customers_count,finished_at,created_at,gross_total:raw->>totalPrice${includeItemDetail?',store_uuid:raw->>storeUuid':''}&${range}&order=service_date.asc,parrot_order_uuid.asc`,settings),
    request<ArchiveItemRow>(`parrot_order_items_history?select=service_date,parrot_item_uuid,parrot_order_uuid,item_status,quantity,total${includeItemDetail?",item_name,category_name,created_at,currency_code:raw->>currencyCode,addons:raw->addons":""}&${range}&order=service_date.asc,parrot_item_uuid.asc`,settings),
  ]);
  const syncFence=await request<ArchiveSyncRow>(`parrot_history_sync_runs?select=id,sync_date,completed_at,orders_seen,items_seen&${syncRange}&status=eq.SUCCESS&order=sync_date.asc,completed_at.desc,id.desc`,settings);
  if(JSON.stringify(syncRows)!==JSON.stringify(syncFence))throw new Error("Parrot archive sync changed during the report. Retry the report.");
  if(new Set(orders.map(row=>row.parrot_order_uuid)).size!==orders.length||new Set(items.map(row=>row.parrot_item_uuid)).size!==items.length)throw new Error("Parrot archive changed during pagination. Retry the report.");
  const successful=new Map<string,ArchiveSyncRow>();for(const row of syncRows)if(!successful.has(row.sync_date))successful.set(row.sync_date,row);
  const ordersByDate=new Map<string,ArchiveOrderRow[]>();for(const row of orders){if(!successful.has(row.service_date))continue;const list=ordersByDate.get(row.service_date)||[];list.push(row);ordersByDate.set(row.service_date,list)}
  const itemsByDate=new Map<string,ArchiveItemRow[]>();for(const row of items){if(!successful.has(row.service_date))continue;const list=itemsByDate.get(row.service_date)||[];list.push(row);itemsByDate.set(row.service_date,list)}
  const result=new Map<string,ArchivedParrotDay>();
  for(const [date,sync] of successful){
    const allOrders=ordersByDate.get(date)||[],allItems=itemsByDate.get(date)||[];
    if(!sync.completed_at||!Number.isFinite(Date.parse(sync.completed_at))||Date.parse(sync.completed_at)<Date.parse(`${date}T00:00:00-06:00`)+86_400_000||allOrders.length!==sync.orders_seen||allItems.length!==sync.items_seen)continue;
    const lastSyncAt=sync.completed_at;
    const dayOrders=allOrders.filter(row=>row.status==="FINISHED"),finishedIds=new Set(dayOrders.map(row=>row.parrot_order_uuid));
    const dayItems=allItems.filter(row=>row.item_status==="ACTIVE"&&finishedIds.has(row.parrot_order_uuid));
    const revenue=round(dayOrders.reduce((sum,row)=>sum+numeric(row.total),0));
    const discounts=round(dayOrders.reduce((sum,row)=>sum+numeric(row.total_discounts),0));
    const grossSales=round(dayOrders.reduce((sum,row)=>{const parsed=row.gross_total===null?NaN:Number(row.gross_total);return sum+(Number.isFinite(parsed)?parsed:numeric(row.total)+numeric(row.total_discounts))},0));
    const itemsSold=Math.round(dayItems.reduce((sum,row)=>sum+numeric(row.quantity),0));
    const customers=Math.round(dayOrders.reduce((sum,row)=>sum+numeric(row.customers_count),0));
    const timedOrders=dayOrders.map(row=>({time:mexicoTime(row.finished_at||row.created_at),total:numeric(row.total)}));
    const hourTotals=Array<number>(24).fill(0);for(const row of timedOrders)if(row.time){const hour=Number(row.time.slice(0,2));if(hour>=0&&hour<24)hourTotals[hour]+=row.total;}
    const hourlyRevenue=hourTotals.map((total,hour)=>({hour,revenue:round(total)}));
    const itemDetail=includeItemDetail?{
      orders:allOrders.map(row=>({uuid:row.parrot_order_uuid,status:row.status,total:row.total,totalPrice:row.gross_total??numeric(row.total)+numeric(row.total_discounts),totalDiscounts:row.total_discounts,createdAt:row.created_at,storeUuid:row.store_uuid})),
      items:allItems.map(row=>({uuid:row.parrot_item_uuid,orderUuid:row.parrot_order_uuid,itemStatus:row.item_status,itemName:row.item_name,categoryName:row.category_name,createdAt:row.created_at,quantity:row.quantity,total:row.total,currencyCode:row.currency_code,...(row.category_name==='Shots'?{addons:row.addons}:{})})),
    }:undefined;
    result.set(date,{date,revenue,grossSales,discounts,orders:dayOrders.length,itemsSold,averageOrder:dayOrders.length?round(revenue/dayOrders.length):0,customers,orderRows:dayOrders.length,itemRows:dayItems.length,lastSyncAt,hourlyRevenue,itemDetail,revenueThrough:(localTime:string)=>round(timedOrders.filter(row=>Boolean(row.time&&row.time<=localTime)).reduce((sum,row)=>sum+row.total,0))});
  }
  onValidatedSync?.(syncFence);
  return result;
}
