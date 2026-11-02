type ArchiveOrderRow={service_date:string;parrot_order_uuid:string;status:string;total:number|string|null;total_discounts:number|string|null;customers_count:number|null;finished_at:string|null;created_at:string|null;gross_total:number|string|null};
type ArchiveItemRow={service_date:string;parrot_item_uuid:string;parrot_order_uuid:string;item_status:string;quantity:number|string|null;total:number|string|null;item_name?:string;category_name?:string|null;created_at?:string|null};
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

async function request<T>(path:string):Promise<T[]>{
  const {url,key,opaque}=config();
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

const numeric=(value:number|string|null|undefined)=>{const n=Number(value??0);return Number.isFinite(n)?n:0};
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const mexicoFormatter=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
const mexicoTime=(value:string|null)=>{if(!value)return null;const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return null;return mexicoFormatter.format(parsed)};

const archiveInFlight=new Map<string,Promise<Map<string,ArchivedParrotDay>>>();
export async function getArchivedParrotDays(startDate:string,endDate:string,includeItemDetail=false):Promise<Map<string,ArchivedParrotDay>>{
 const key=`${startDate}:${endDate}:${includeItemDetail}`,existing=archiveInFlight.get(key);if(existing)return existing;
 const pending=loadArchivedParrotDays(startDate,endDate,includeItemDetail);archiveInFlight.set(key,pending);
 try{return await pending}finally{if(archiveInFlight.get(key)===pending)archiveInFlight.delete(key)}
}
async function loadArchivedParrotDays(startDate:string,endDate:string,includeItemDetail:boolean):Promise<Map<string,ArchivedParrotDay>>{
  if(startDate>endDate)return new Map();
  const range=`service_date=gte.${encodeURIComponent(startDate)}&service_date=lte.${encodeURIComponent(endDate)}`;
  const syncRange=`sync_date=gte.${encodeURIComponent(startDate)}&sync_date=lte.${encodeURIComponent(endDate)}`;
  const [syncRows,orders,items]=await Promise.all([
    request<ArchiveSyncRow>(`parrot_history_sync_runs?select=id,sync_date,completed_at,orders_seen,items_seen&${syncRange}&status=eq.SUCCESS&order=sync_date.asc,completed_at.desc,id.desc`),
    request<ArchiveOrderRow>(`parrot_orders_history?select=service_date,parrot_order_uuid,status,total,total_discounts,customers_count,finished_at,created_at,gross_total:raw->>totalPrice&${range}&order=service_date.asc,parrot_order_uuid.asc`),
    request<ArchiveItemRow>(`parrot_order_items_history?select=service_date,parrot_item_uuid,parrot_order_uuid,item_status,quantity,total${includeItemDetail?",item_name,category_name,created_at":""}&${range}&order=service_date.asc,parrot_item_uuid.asc`),
  ]);
  const syncFence=await request<ArchiveSyncRow>(`parrot_history_sync_runs?select=id,sync_date,completed_at,orders_seen,items_seen&${syncRange}&status=eq.SUCCESS&order=sync_date.asc,completed_at.desc,id.desc`);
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
      orders:allOrders.map(row=>({uuid:row.parrot_order_uuid,status:row.status,total:row.total,totalPrice:row.gross_total??numeric(row.total)+numeric(row.total_discounts),totalDiscounts:row.total_discounts})),
      items:allItems.map(row=>({uuid:row.parrot_item_uuid,orderUuid:row.parrot_order_uuid,itemStatus:row.item_status,itemName:row.item_name,categoryName:row.category_name,createdAt:row.created_at,quantity:row.quantity,total:row.total})),
    }:undefined;
    result.set(date,{date,revenue,grossSales,discounts,orders:dayOrders.length,itemsSold,averageOrder:dayOrders.length?round(revenue/dayOrders.length):0,customers,orderRows:dayOrders.length,itemRows:dayItems.length,lastSyncAt,hourlyRevenue,itemDetail,revenueThrough:(localTime:string)=>round(timedOrders.filter(row=>Boolean(row.time&&row.time<=localTime)).reduce((sum,row)=>sum+row.total,0))});
  }
  return result;
}
