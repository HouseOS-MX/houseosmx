type ArchiveOrderRow={service_date:string;parrot_order_uuid:string;total:number|string|null;total_discounts:number|string|null;customers_count:number|null;finished_at:string|null;created_at:string|null;raw:Record<string,unknown>|null};
type ArchiveItemRow={service_date:string;parrot_order_uuid:string;quantity:number|string|null;total:number|string|null};
type ArchiveSyncRow={sync_date:string;completed_at:string|null};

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
  revenueThrough:(localTime:string)=>number;
};

function config(){
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
  const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  if(!url||!key)throw new Error("Managed Supabase archive is not configured.");
  return{url,key,opaque:key.startsWith("sb_secret_")};
}

async function request<T>(path:string):Promise<T>{
  const {url,key,opaque}=config();
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),5000);
  try{
    const headers:Record<string,string>={apikey:key,accept:"application/json"};if(!opaque)headers.Authorization=`Bearer ${key}`;
    const response=await fetch(`${url}/rest/v1/${path}`,{cache:"no-store",signal:controller.signal,headers});
    const text=await response.text();let data:unknown=null;try{data=text?JSON.parse(text):null}catch{data=text}
    if(!response.ok){const row=data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:null;throw new Error(typeof row?.message==="string"?row.message:`Supabase archive request failed (${response.status}).`)}
    return data as T;
  }finally{clearTimeout(timer)}
}

const numeric=(value:number|string|null|undefined)=>{const n=Number(value??0);return Number.isFinite(n)?n:0};
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const mexicoTime=(value:string|null)=>{if(!value)return null;const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return null;return new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(parsed)};

export async function getArchivedParrotDays(startDate:string,endDate:string):Promise<Map<string,ArchivedParrotDay>>{
  if(startDate>endDate)return new Map();
  const range=`service_date=gte.${encodeURIComponent(startDate)}&service_date=lte.${encodeURIComponent(endDate)}`;
  const syncRange=`sync_date=gte.${encodeURIComponent(startDate)}&sync_date=lte.${encodeURIComponent(endDate)}`;
  const [syncRows,orders,items]=await Promise.all([
    request<ArchiveSyncRow[]>(`parrot_history_sync_runs?select=sync_date,completed_at&${syncRange}&status=eq.SUCCESS&order=sync_date.asc,completed_at.desc`),
    request<ArchiveOrderRow[]>(`parrot_orders_history?select=service_date,parrot_order_uuid,total,total_discounts,customers_count,finished_at,created_at,raw&${range}&status=eq.FINISHED&order=service_date.asc`),
    request<ArchiveItemRow[]>(`parrot_order_items_history?select=service_date,parrot_order_uuid,quantity,total&${range}&item_status=eq.ACTIVE&order=service_date.asc`),
  ]);
  const successful=new Map<string,string|null>();for(const row of syncRows)if(!successful.has(row.sync_date))successful.set(row.sync_date,row.completed_at);
  const ordersByDate=new Map<string,ArchiveOrderRow[]>();for(const row of orders){if(!successful.has(row.service_date))continue;const list=ordersByDate.get(row.service_date)||[];list.push(row);ordersByDate.set(row.service_date,list)}
  const itemsByDate=new Map<string,ArchiveItemRow[]>();for(const row of items){if(!successful.has(row.service_date))continue;const list=itemsByDate.get(row.service_date)||[];list.push(row);itemsByDate.set(row.service_date,list)}
  const result=new Map<string,ArchivedParrotDay>();
  for(const [date,lastSyncAt] of successful){
    const dayOrders=ordersByDate.get(date)||[],finishedIds=new Set(dayOrders.map(row=>row.parrot_order_uuid));
    const dayItems=(itemsByDate.get(date)||[]).filter(row=>finishedIds.has(row.parrot_order_uuid));
    const revenue=round(dayOrders.reduce((sum,row)=>sum+numeric(row.total),0));
    const discounts=round(dayOrders.reduce((sum,row)=>sum+numeric(row.total_discounts),0));
    const grossSales=round(dayOrders.reduce((sum,row)=>{const raw=row.raw&&typeof row.raw==="object"?row.raw:null;const rawGross=raw?.totalPrice;const parsed=typeof rawGross==="number"?rawGross:typeof rawGross==="string"?Number(rawGross):NaN;return sum+(Number.isFinite(parsed)?parsed:numeric(row.total)+numeric(row.total_discounts))},0));
    const itemsSold=Math.round(dayItems.reduce((sum,row)=>sum+numeric(row.quantity),0));
    const customers=Math.round(dayOrders.reduce((sum,row)=>sum+numeric(row.customers_count),0));
    result.set(date,{date,revenue,grossSales,discounts,orders:dayOrders.length,itemsSold,averageOrder:dayOrders.length?round(revenue/dayOrders.length):0,customers,orderRows:dayOrders.length,itemRows:dayItems.length,lastSyncAt,revenueThrough:(localTime:string)=>round(dayOrders.filter(row=>{const time=mexicoTime(row.finished_at||row.created_at);return Boolean(time&&time<=localTime)}).reduce((sum,row)=>sum+numeric(row.total),0))});
  }
  return result;
}
