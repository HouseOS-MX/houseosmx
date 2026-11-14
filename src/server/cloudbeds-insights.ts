import {cloudbedsProducerReadFetch} from './cloudbeds-request';
const INSIGHTS_BASE="https://api.cloudbeds.com/datainsights/v1.1";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const OCCUPANCY_DATASET_ID=7;
const LEGACY_OCCUPANCY_DATASET_ID=4;

type JsonRecord=Record<string,unknown>;
export type InsightsStatus="LIVE"|"AUTH_REQUIRED"|"UNAVAILABLE"|"NO_REPORT";
export type InsightsSourceType="CLASSIC_REPORT"|"SAVED_REPORT"|"STOCK_REPORT"|null;

export type CloudbedsOccupancyInsights={
  status:InsightsStatus;
  message:string;
  datasetId:number;
  datasetUpdatedAt:string|null;
  sourceType:InsightsSourceType;
  reportId:string|null;
  reportTitle:string|null;
  date:string;
  occupancyPct:number|null;
  adr:number|null;
  revpar:number|null;
  rawMetricNames:string[];
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function arr(value:unknown):unknown[]{return Array.isArray(value)?value:[]}
function stringValue(value:unknown):string|null{if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value);return null}
function numberValue(value:unknown):number|null{if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"){const cleaned=value.replace(/[$,%\s,]/g,"");if(cleaned&&Number.isFinite(Number(cleaned)))return Number(cleaned)}return null}
function firstString(row:JsonRecord|null,keys:string[]){if(!row)return null;for(const key of keys){const value=stringValue(row[key]);if(value)return value}return null}

function insightsToken(){
  return (process.env.CLOUDBEDS_ACCOUNTING_TOKEN||process.env.CLOUDBEDS_ACCESS_TOKEN||process.env.CLOUDBEDS_API_KEY||"").trim();
}

async function insightsRequest(path:string,options:{method?:"GET"|"POST";query?:Record<string,string|number|boolean|Array<string|number>|undefined>;body?:unknown}={}){
  const token=insightsToken();
  if(!token){const error=new Error("Cloudbeds Insights credential is not configured.") as Error&{status?:number};error.status=401;throw error}
  const url=new URL(`${INSIGHTS_BASE}${path}`);
  for(const [key,value] of Object.entries(options.query||{})){
    if(value===undefined)continue;
    if(Array.isArray(value)){for(const item of value)url.searchParams.append(key,String(item))}else url.searchParams.set(key,String(value));
  }
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);
  try{
    const response=await cloudbedsProducerReadFetch(url,{method:options.method||"GET",cache:"no-store",signal:controller.signal,headers:{accept:"application/json","content-type":"application/json",Authorization:`Bearer ${token}`,"X-PROPERTY-ID":PROPERTY_ID},body:options.body===undefined?undefined:JSON.stringify(options.body)});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=text}
    if(!response.ok){const root=record(payload);const nested=record(root?.error);const message=firstString(root,["message","detail","title"])||firstString(nested,["message","description","detail","title"])||`Cloudbeds Insights failed (${response.status}).`;const error=new Error(message) as Error&{status?:number};error.status=response.status;throw error}
    return payload;
  }finally{clearTimeout(timer)}
}

function reportId(row:JsonRecord){return firstString(row,["id","report_id","reportId","stock_report_id","stockReportId"])}
function reportTitle(row:JsonRecord){return firstString(row,["title","name","report_name","reportName"])||"Cloudbeds Occupancy report"}
function reportScore(row:JsonRecord){const text=JSON.stringify(row).toLowerCase();let score=0;if(text.includes("occupancy"))score+=10;if(text.includes("adr"))score+=8;if(text.includes("revpar"))score+=8;if(text.includes("production"))score+=4;if(text.includes("room"))score+=2;return score}

function collectRecordArrays(value:unknown,depth=0,out:JsonRecord[][]=[]){
  if(depth>5)return out;
  if(Array.isArray(value)){
    const rows=value.map(record).filter(Boolean) as JsonRecord[];
    if(rows.length)out.push(rows);
    for(const item of value)collectRecordArrays(item,depth+1,out);
    return out;
  }
  const root=record(value);if(!root)return out;
  for(const child of Object.values(root))collectRecordArrays(child,depth+1,out);
  return out;
}

function resultRows(payload:unknown):JsonRecord[]{
  if(Array.isArray(payload))return payload.map(record).filter(Boolean) as JsonRecord[];
  const candidates=collectRecordArrays(payload);
  if(!candidates.length)return[];
  candidates.sort((a,b)=>{
    const score=(rows:JsonRecord[])=>rows.reduce((sum,row)=>sum+(reportId(row)?10:0)+(firstString(row,["title","name","report_name","reportName"])?2:0),0);
    return score(b)-score(a)||b.length-a.length;
  });
  return candidates[0];
}

function reportBody(report:JsonRecord,date:string,datasetId:number,includeDataset=false){
  const keys=["columns","group_rows","group_columns","custom_cdfs","filters","sort","settings","periods","formats","comparisons"];
  const body:JsonRecord={property_ids:[Number(PROPERTY_ID)]};
  if(includeDataset)body.dataset_id=datasetId;
  for(const key of keys)if(key in report)body[key]=key==="filters"?rewriteDateFilters(report[key],date):report[key];
  return body;
}

const looksLikeDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)||/today|yesterday|day|date/i.test(value);
function rewriteDateFilters(value:unknown,date:string,parentHint=""):unknown{
  if(Array.isArray(value))return value.map(item=>rewriteDateFilters(item,date,parentHint));
  const row=record(value);if(!row)return value;
  const hint=`${parentHint} ${firstString(row,["column","field","name","title","label","cdf","key"])||""} ${JSON.stringify(row.cdf||"")}`.toLowerCase();
  const dateContext=/date|day|stay|service/.test(hint);
  const out:JsonRecord={};
  for(const [key,current] of Object.entries(row)){
    const lower=key.toLowerCase();
    if(dateContext&&["value","from","to","start","end","start_date","end_date"].includes(lower)&&typeof current==="string"&&looksLikeDate(current)){out[key]=date;continue}
    if(dateContext&&lower==="values"&&Array.isArray(current)&&current.every(item=>typeof item==="string")){out[key]=current.map(()=>date);continue}
    out[key]=rewriteDateFilters(current,date,`${hint} ${key}`);
  }
  return out;
}

function headerName(value:unknown,index:number){
  const row=record(value);if(!row)return typeof value==="string"?value:`column ${index+1}`;
  return firstString(row,["title","label","name","column","cdf","metric","key","display_name","displayName"])||JSON.stringify(row).slice(0,180);
}

function flattenTabularMetrics(value:unknown,out:Array<{name:string;value:number}>=[]){
  const root=record(value);if(!root)return out;
  const headers=arr(root.headers);
  const records=arr(root.records);
  if(headers.length&&records.length){
    const names=headers.map((header,index)=>headerName(header,index));
    for(const rawRow of records){
      if(Array.isArray(rawRow)){
        rawRow.forEach((cell,index)=>{const numeric=numberValue(cell);if(numeric!==null)out.push({name:(names[index]||`column ${index+1}`).toLowerCase(),value:numeric})});
      }else{
        const row=record(rawRow);if(row){for(const [key,cell] of Object.entries(row)){const numeric=numberValue(cell);if(numeric!==null)out.push({name:`${names.find(name=>name.toLowerCase().includes(key.toLowerCase()))||key}`.toLowerCase(),value:numeric})}}
      }
    }
  }
  for(const child of Object.values(root))if(child&&typeof child==="object")flattenTabularMetrics(child,out);
  return out;
}

function flattenMetrics(value:unknown,path:string[]=[],out:Array<{name:string;value:number}>=[]){
  if(Array.isArray(value)){value.forEach((item,index)=>flattenMetrics(item,[...path,String(index)],out));return out}
  const row=record(value);
  if(row){
    const label=firstString(row,["title","label","name","column","cdf","metric","key","display_name","displayName"]);
    for(const [key,child] of Object.entries(row)){
      const next=label?[...path,label,key]:[...path,key];
      const numeric=numberValue(child);
      if(numeric!==null&&typeof child!=="object")out.push({name:next.join(" ").toLowerCase(),value:numeric});else flattenMetrics(child,next,out);
    }
  }
  return out;
}

function allMetrics(value:unknown){
  const combined=[...flattenTabularMetrics(value),...flattenMetrics(value)];
  const seen=new Set<string>();
  return combined.filter(item=>{const key=`${item.name}|${item.value}`;if(seen.has(key))return false;seen.add(key);return true});
}

function metric(metrics:Array<{name:string;value:number}>,kind:"adr"|"revpar"|"occupancy"){
  const patterns=kind==="adr"?[/\badr\b/i,/average daily rate/i]:kind==="revpar"?[/revpar/i,/revenue per available/i]:[/occupancy percentage/i,/occupancy percent/i,/percentage occupied/i,/occupancy rate/i,/\boccupancy\b/i];
  const matches=metrics.filter(item=>patterns.some(pattern=>pattern.test(item.name)));
  if(!matches.length)return null;
  const best=matches.sort((a,b)=>patterns.findIndex(pattern=>pattern.test(a.name))-patterns.findIndex(pattern=>pattern.test(b.name)))[0].value;
  if(kind==="occupancy"&&best>=0&&best<=1)return Math.round(best*10000)/100;
  return Math.round(best*100)/100;
}

function updatedAt(payload:unknown){
  const root=record(payload);const data=record(root?.data);return firstString(root,["updated_at","updatedAt","last_updated","lastUpdated"])||firstString(data,["updated_at","updatedAt","last_updated","lastUpdated"]);
}

function classicReportArgs(date:string){
  const [year,month,day]=date.split("-");
  return{report_year:year,period_start:`${month}-${day}`,period_end:`${month}-${day}`,grouping:"day"};
}

function classicResultValue(payload:unknown,date:string,key:"adr"|"revpar"|"occupancy"){
  const root=record(payload);const rows=arr(root?.results).map(record).filter(Boolean) as JsonRecord[];
  if(!rows.length)return null;
  const mmdd=date.slice(5);const row=rows.find(item=>{const rowDate=firstString(item,["date"]);return rowDate===date||rowDate?.endsWith(mmdd)})||rows[0];
  const value=numberValue(row[key]);
  if(value===null)return null;
  if(key==="occupancy"&&value>=0&&value<=1)return Math.round(value*10000)/100;
  return Math.round(value*100)/100;
}

async function classicProductionMetrics(date:string){
  const body=classicReportArgs(date);
  const [adrResult,revparResult,occupancyResult]=await Promise.allSettled([
    insightsRequest("/classic_reports/production_reports/adr",{method:"POST",body}),
    insightsRequest("/classic_reports/production_reports/revpar",{method:"POST",body}),
    insightsRequest("/classic_reports/production_reports/rooms_sold",{method:"POST",body}),
  ]);
  const adr=adrResult.status==="fulfilled"?classicResultValue(adrResult.value,date,"adr"):null;
  const revpar=revparResult.status==="fulfilled"?classicResultValue(revparResult.value,date,"revpar"):null;
  const occupancyPct=occupancyResult.status==="fulfilled"?classicResultValue(occupancyResult.value,date,"occupancy"):null;
  return{adr,revpar,occupancyPct,errors:[adrResult,revparResult,occupancyResult].filter(result=>result.status==="rejected").map(result=>result.status==="rejected"&&result.reason instanceof Error?result.reason.message:"Cloudbeds classic report unavailable")};
}

async function reportCandidates(datasetId:number){
  const [savedPayload,stockCountryPayload,stockAllPayload,stockSearchPayload]=await Promise.all([
    insightsRequest("/reports",{query:{limit:100,dataset_ids:[datasetId]}}).catch(()=>null),
    insightsRequest("/stock_reports",{query:{limit:100,dataset_ids:[datasetId],property_country_only:true}}).catch(()=>null),
    insightsRequest("/stock_reports",{query:{limit:100,dataset_ids:[datasetId],include_cloudbeds:true}}).catch(()=>null),
    insightsRequest("/stock_reports/search",{query:{limit:100,dataset_ids:[datasetId]}}).catch(()=>null),
  ]);
  const saved=resultRows(savedPayload);
  const stock=[...resultRows(stockCountryPayload),...resultRows(stockAllPayload),...resultRows(stockSearchPayload)];
  const seen=new Set<string>();
  return [
    ...saved.map(row=>({row,type:"SAVED_REPORT" as const,datasetId})),
    ...stock.map(row=>({row,type:"STOCK_REPORT" as const,datasetId})),
  ].filter(item=>{const id=reportId(item.row);if(!id)return false;const key=`${item.type}:${id}`;if(seen.has(key))return false;seen.add(key);return true}).sort((a,b)=>reportScore(b.row)-reportScore(a.row));
}

async function runCandidate(item:{row:JsonRecord;type:"SAVED_REPORT"|"STOCK_REPORT";datasetId:number},date:string){
  const id=reportId(item.row)!;
  const base=item.type==="SAVED_REPORT"?"/reports":"/stock_reports";
  const structure=record(await insightsRequest(`${base}/${id}`))||item.row;
  const body=reportBody(structure,date,item.datasetId,item.type==="SAVED_REPORT");
  let result:unknown;
  if(item.type==="SAVED_REPORT"){
    try{result=await insightsRequest("/reports/query/summary",{method:"POST",query:{format:"raw",mode:"Run"},body})}catch{result=await insightsRequest(`/reports/${id}/summary`,{query:{format:"raw"}})}
  }else{
    try{result=await insightsRequest(`/stock_reports/${id}/query/summary`,{method:"POST",query:{format:"raw",mode:"Run"},body})}catch{result=await insightsRequest(`/stock_reports/${id}/summary`,{query:{format:"raw"}})}
  }
  const metrics=allMetrics(result);
  return{item,id,metrics,adr:metric(metrics,"adr"),revpar:metric(metrics,"revpar"),occupancyPct:metric(metrics,"occupancy")};
}

export async function getCloudbedsOccupancyInsights(date:string):Promise<CloudbedsOccupancyInsights>{
  try{
    await insightsRequest("/health");
    const primaryUpdated=await insightsRequest(`/datasets/${OCCUPANCY_DATASET_ID}/updated_at`).catch(()=>null);
    const legacyUpdated=primaryUpdated?null:await insightsRequest(`/datasets/${LEGACY_OCCUPANCY_DATASET_ID}/updated_at`).catch(()=>null);
    const datasetId=primaryUpdated?OCCUPANCY_DATASET_ID:LEGACY_OCCUPANCY_DATASET_ID;
    const datasetUpdatedAt=updatedAt(primaryUpdated||legacyUpdated);

    const classic=await classicProductionMetrics(date);
    if(classic.adr!==null&&classic.revpar!==null){
      return{status:"LIVE",message:"ADR and RevPAR are sourced directly from Cloudbeds production reports for the selected service date. House OS does not recalculate them from the accounting ledger.",datasetId,datasetUpdatedAt,sourceType:"CLASSIC_REPORT",reportId:null,reportTitle:"Cloudbeds Production Reports · ADR / RevPAR",date,occupancyPct:classic.occupancyPct,adr:classic.adr,revpar:classic.revpar,rawMetricNames:["classic production adr","classic production revpar",...(classic.occupancyPct!==null?["classic production occupancy"]:[])]};
    }

    let candidates=await reportCandidates(OCCUPANCY_DATASET_ID);
    let candidateDatasetId=OCCUPANCY_DATASET_ID;
    if(!candidates.length){candidates=await reportCandidates(LEGACY_OCCUPANCY_DATASET_ID);candidateDatasetId=LEGACY_OCCUPANCY_DATASET_ID}
    if(!candidates.length){
      const classicDetail=classic.errors.length?` Classic production endpoints returned: ${classic.errors.join(" | ")}.`:"";
      return{status:"NO_REPORT",message:`Cloudbeds Insights is connected, but neither the direct production ADR/RevPAR reports nor a usable Occupancy report returned values for this property.${classicDetail}`,datasetId,datasetUpdatedAt,sourceType:null,reportId:null,reportTitle:null,date,occupancyPct:classic.occupancyPct,adr:classic.adr,revpar:classic.revpar,rawMetricNames:[]};
    }

    let best:Awaited<ReturnType<typeof runCandidate>>|null=null;
    for(const candidate of candidates.slice(0,12)){
      try{
        const result=await runCandidate(candidate,date);
        const score=(result.adr!==null?3:0)+(result.revpar!==null?3:0)+(result.occupancyPct!==null?2:0)+reportScore(candidate.row)/100;
        const bestScore=best?((best.adr!==null?3:0)+(best.revpar!==null?3:0)+(best.occupancyPct!==null?2:0)+reportScore(best.item.row)/100):-1;
        if(score>bestScore)best=result;
        if(result.adr!==null&&result.revpar!==null)break;
      }catch{continue}
    }
    if(!best||best.adr===null||best.revpar===null){return{status:"NO_REPORT",message:`Cloudbeds Insights access is live and ${candidates.length} Occupancy report candidate${candidates.length===1?" was":"s were"} found, but ADR and RevPAR could not both be identified in the returned report data.`,datasetId:candidateDatasetId,datasetUpdatedAt,sourceType:best?.item.type??null,reportId:best?.id??null,reportTitle:best?reportTitle(best.item.row):null,date,occupancyPct:best?.occupancyPct??classic.occupancyPct,adr:best?.adr??classic.adr,revpar:best?.revpar??classic.revpar,rawMetricNames:best?.metrics.slice(0,40).map(x=>x.name)??[]};}
    return{status:"LIVE",message:"ADR and RevPAR are sourced from Cloudbeds Insights reporting, not recalculated by House OS.",datasetId:candidateDatasetId,datasetUpdatedAt,sourceType:best.item.type,reportId:best.id,reportTitle:reportTitle(best.item.row),date,occupancyPct:best.occupancyPct,adr:best.adr,revpar:best.revpar,rawMetricNames:best.metrics.slice(0,40).map(x=>x.name)};
  }catch(error){
    const status=(error as Error&{status?:number}).status;const authRequired=status===401||status===403;
    return{status:authRequired?"AUTH_REQUIRED":"UNAVAILABLE",message:authRequired?"The Cloudbeds credential cannot read Data Insights Occupancy. Enable Data Insights Occupancy · Read on the credential.":error instanceof Error?error.message:"Cloudbeds Insights unavailable.",datasetId:OCCUPANCY_DATASET_ID,datasetUpdatedAt:null,sourceType:null,reportId:null,reportTitle:null,date,occupancyPct:null,adr:null,revpar:null,rawMetricNames:[]};
  }
}
