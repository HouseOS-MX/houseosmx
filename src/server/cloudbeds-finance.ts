import {getCloudbedsTodaySnapshot} from "@/server/cloudbeds";

const ACCOUNTING_BASE="https://api.cloudbeds.com/accounting/v1.0";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROPERTY_TIME_ZONE="America/Mexico_City";

type JsonRecord=Record<string,unknown>;

type AccountingStatus="LIVE"|"AUTH_REQUIRED"|"UNAVAILABLE";
type AuthSource="ACCOUNTING_TOKEN"|"ACCESS_TOKEN"|"LEGACY_API_KEY_PROBE"|null;

export type CloudbedsFinancialPulse={
  ok:true;
  source:"cloudbeds";
  property:{id:string;name:string};
  date:string;
  asOf:string;
  accounting:{status:AccountingStatus;authSource:AuthSource;message:string};
  operations:{
    occupancyPct:number;
    occupiedUnits:number;
    bookedUnits:number;
    availableUnits:number;
    pendingArrivalUnits:number;
    pendingDepartureUnits:number;
  };
  financial:null|{
    currency:string;
    postedRevenue:number;
    roomRevenue:number;
    otherRevenue:number;
    taxes:number;
    fees:number;
    grossGuestCharges:number;
    collected:number;
    refunds:number;
    netCollected:number;
    depositPaymentsCollected:number;
    cashCollected:number;
    bankTransferCollected:number;
    cardCollected:number;
    otherPaymentsCollected:number;
    adrEstimate:number|null;
    revparEstimate:number|null;
    metricBasis:string;
    serviceDateTransactionCount:number;
    collectionTransactionCount:number;
    routedServiceTransactionsExcluded:number;
    routedCollectionTransactionsExcluded:number;
    outstandingBalance:null;
    depositsBalance:null;
  };
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function arr(value:unknown):unknown[]{return Array.isArray(value)?value:[]}
function str(r:JsonRecord|null,keys:string[]):string|null{if(!r)return null;for(const key of keys){const value=r[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number")return String(value)}return null}
function num(r:JsonRecord|null,keys:string[]):number{if(!r)return 0;for(const key of keys){const value=r[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value)}return 0}

function accountingToken():{token:string;source:AuthSource}{
  const dedicated=(process.env.CLOUDBEDS_ACCOUNTING_TOKEN||"").trim();
  if(dedicated)return{token:dedicated,source:"ACCOUNTING_TOKEN"};
  const access=(process.env.CLOUDBEDS_ACCESS_TOKEN||"").trim();
  if(access)return{token:access,source:"ACCESS_TOKEN"};
  const legacy=(process.env.CLOUDBEDS_API_KEY||"").trim();
  if(legacy)return{token:legacy,source:"LEGACY_API_KEY_PROBE"};
  return{token:"",source:null};
}

function nextDate(date:string){const [y,m,d]=date.split("-").map(Number);const next=new Date(Date.UTC(y,m-1,d+1));return next.toISOString().slice(0,10)}

// Apapacho operates in Mexico City. Mexico City has remained UTC-06:00 year-round since 2022.
// Keeping the range explicit avoids mixing a guest-facing service date with the moment cash was collected.
function transactionUtcRange(date:string){return{from:`${date}T06:00:00Z`,to:`${nextDate(date)}T06:00:00Z`}}

async function accountingPost(path:string,body:unknown){
  const auth=accountingToken();
  if(!auth.token){const error=new Error("Cloudbeds Accounting OAuth/Bearer token is not configured.");(error as Error&{status?:number}).status=401;throw error}
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);
  try{
    const response=await fetch(`${ACCOUNTING_BASE}${path}`,{method:"POST",cache:"no-store",signal:controller.signal,headers:{accept:"application/json","content-type":"application/json",Authorization:`Bearer ${auth.token}`,"X-Property-ID":PROPERTY_ID},body:JSON.stringify(body)});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok){const root=record(payload);const message=str(root,["message","error","detail","title"])||`Cloudbeds Accounting API failed (${response.status}).`;const error=new Error(message) as Error&{status?:number};error.status=response.status;throw error}
    return payload;
  }finally{clearTimeout(timer)}
}

function responseTransactions(payload:unknown):JsonRecord[]{
  if(Array.isArray(payload))return payload.map(record).filter(Boolean) as JsonRecord[];
  const root=record(payload);if(!root)return[];
  for(const key of ["transactions","data","items","results"]){const value=root[key];if(Array.isArray(value))return value.map(record).filter(Boolean) as JsonRecord[]}
  const data=record(root.data);if(data){for(const key of ["transactions","items","results"]){const value=data[key];if(Array.isArray(value))return value.map(record).filter(Boolean) as JsonRecord[]}}
  return[];
}
function nextPageToken(payload:unknown){const root=record(payload);const data=record(root?.data);return str(root,["nextPageToken","next_page_token","pageToken"])||str(data,["nextPageToken","next_page_token","pageToken"])}

async function searchTransactions(filters:unknown){
  const rows:JsonRecord[]=[];let pageToken:string|null=null;
  for(let page=0;page<10;page++){
    const payload=await accountingPost("/transactions",{filters,pageToken,limit:1100,sort:[{field:"transaction_datetime",direction:"asc"}]});
    const batch=responseTransactions(payload);rows.push(...batch);const next=nextPageToken(payload);if(!next||next===pageToken||batch.length===0)break;pageToken=next;
  }
  return rows;
}

const baseCode=(code:string)=>code.replace(/[ARV]$/i,"");
const isRouted=(code:string)=>code.toUpperCase().endsWith("R");
const isRoomRevenue=(code:string)=>["1000","1100","1200"].includes(baseCode(code));
const isOtherRevenue=(code:string)=>["2000","2900","3000","4000","5000"].includes(baseCode(code));
const isTax=(code:string)=>baseCode(code)==="8000";
const isFee=(code:string)=>baseCode(code)==="8100";
const isPayment=(code:string)=>["9000","9100","9200","9300"].includes(baseCode(code));
const isRefund=(code:string)=>isPayment(code)&&code.toUpperCase().endsWith("A");
const isPaymentVoid=(code:string)=>isPayment(code)&&code.toUpperCase().endsWith("V");
const rounded=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;

function internalCode(row:JsonRecord){return (str(row,["internalTransactionCode","internal_code","internalCode"])||"").toUpperCase()}
function currencyFrom(rows:JsonRecord[]){for(const row of rows){const currency=str(row,["currency"]);if(currency)return currency.toUpperCase()}return"MXN"}
function accountCategory(row:JsonRecord){const account=record(row.account);return (str(account,["category","name"])||"").toUpperCase()}

export async function getCloudbedsFinancialPulse():Promise<CloudbedsFinancialPulse>{
  const snapshot=await getCloudbedsTodaySnapshot();
  const auth=accountingToken();
  const base={ok:true as const,source:"cloudbeds" as const,property:snapshot.property,date:snapshot.date,asOf:new Date().toISOString(),operations:{occupancyPct:snapshot.counts.occupancyPct,occupiedUnits:snapshot.counts.occupiedUnits,bookedUnits:snapshot.counts.bookedUnits,availableUnits:snapshot.counts.availableUnits,pendingArrivalUnits:snapshot.counts.pendingArrivalUnits,pendingDepartureUnits:snapshot.counts.pendingDepartureUnits}};
  if(!auth.token)return{...base,accounting:{status:"AUTH_REQUIRED",authSource:null,message:"Cloudbeds operations are live, but Accounting API access requires an OAuth/Bearer token."},financial:null};

  try{
    const range=transactionUtcRange(snapshot.date);
    const [serviceRows,collectionRows]=await Promise.all([
      searchTransactions({field:"service_date",operator:"equals",value:snapshot.date}),
      searchTransactions({and:[{field:"transaction_datetime",operator:"greater_than_or_equal",value:range.from},{field:"transaction_datetime",operator:"less_than",value:range.to}]}),
    ]);

    const routedServiceTransactionsExcluded=serviceRows.filter(row=>isRouted(internalCode(row))).length;
    const routedCollectionTransactionsExcluded=collectionRows.filter(row=>isRouted(internalCode(row))).length;

    let roomRevenue=0,otherRevenue=0,taxes=0,fees=0;
    for(const row of serviceRows){
      const code=internalCode(row);if(!code||isRouted(code))continue;
      const amount=num(row,["amount"]);
      // Cloudbeds R codes are folio-routing transfers. They move the same economic
      // transaction between folios and must not be counted as new revenue/tax/fee.
      // Base, Adjustment (A), and Void (V) entries retain their native signed amount
      // so genuine corrections continue to change the property's economic total.
      if(isRoomRevenue(code))roomRevenue+=amount;else if(isOtherRevenue(code))otherRevenue+=amount;else if(isTax(code))taxes+=amount;else if(isFee(code))fees+=amount;
    }

    let collected=0,refunds=0,depositPaymentsCollected=0,cashCollected=0,bankTransferCollected=0,cardCollected=0,otherPaymentsCollected=0;
    for(const row of collectionRows){
      const code=internalCode(row);if(!isPayment(code)||isRouted(code))continue;
      const amount=num(row,["amount"]);const base=baseCode(code);
      if(isRefund(code)){refunds+=Math.abs(amount);continue}
      const inflow=-amount;
      // Standard Cloudbeds payment entries are credits (negative amounts). A payment
      // void reverses prior cash collection, so keep its signed reversal instead of
      // pretending the original collection never happened.
      const contribution=isPaymentVoid(code)?inflow:Math.max(0,inflow);
      collected+=contribution;
      if(accountCategory(row).includes("DEPOSIT"))depositPaymentsCollected+=contribution;
      if(base==="9100")cashCollected+=contribution;else if(base==="9200")bankTransferCollected+=contribution;else if(base==="9300")cardCollected+=contribution;else otherPaymentsCollected+=contribution;
    }

    const postedRevenue=roomRevenue+otherRevenue;const grossGuestCharges=postedRevenue+taxes+fees;const netCollected=collected-refunds;
    const adrEstimate=snapshot.counts.bookedUnits>0?roomRevenue/snapshot.counts.bookedUnits:null;
    const revparEstimate=snapshot.counts.availableUnits>0?roomRevenue/snapshot.counts.availableUnits:null;
    const currency=currencyFrom([...serviceRows,...collectionRows]);
    const legacyProbe=auth.source==="LEGACY_API_KEY_PROBE";
    return{...base,accounting:{status:"LIVE",authSource:auth.source,message:legacyProbe?"Accounting API accepted the existing Cloudbeds credential as a Bearer token.":"Cloudbeds Accounting API connected."},financial:{currency,postedRevenue:rounded(postedRevenue),roomRevenue:rounded(roomRevenue),otherRevenue:rounded(otherRevenue),taxes:rounded(taxes),fees:rounded(fees),grossGuestCharges:rounded(grossGuestCharges),collected:rounded(collected),refunds:rounded(refunds),netCollected:rounded(netCollected),depositPaymentsCollected:rounded(depositPaymentsCollected),cashCollected:rounded(cashCollected),bankTransferCollected:rounded(bankTransferCollected),cardCollected:rounded(cardCollected),otherPaymentsCollected:rounded(otherPaymentsCollected),adrEstimate:adrEstimate===null?null:rounded(adrEstimate),revparEstimate:revparEstimate===null?null:rounded(revparEstimate),metricBasis:"Cloudbeds service-date economic totals exclude routed (R) folio-transfer entries; adjustments and voids retain their signed effect. ADR/RevPAR remain operating estimates until Insights is connected.",serviceDateTransactionCount:serviceRows.length,collectionTransactionCount:collectionRows.length,routedServiceTransactionsExcluded,routedCollectionTransactionsExcluded,outstandingBalance:null,depositsBalance:null}};
  }catch(error){
    const status=(error as Error&{status?:number}).status;const authRequired=status===401||status===403;
    return{...base,accounting:{status:authRequired?"AUTH_REQUIRED":"UNAVAILABLE",authSource:auth.source,message:authRequired?"The current Cloudbeds credential cannot read the Accounting API. Add an OAuth/Bearer Accounting token to CLOUDBEDS_ACCOUNTING_TOKEN.":error instanceof Error?error.message:"Cloudbeds Accounting API unavailable."},financial:null};
  }
}
