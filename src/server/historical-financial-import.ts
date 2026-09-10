import {createHash} from 'node:crypto';
import type {HistoricalImport,HistoricalMetric,HistoricalValue,SourceCell,HistoricalWarning,HistoricalStore} from '@/domain/historical-financial';
import {strictCalendarDate} from '@/domain/historical-financial';
export function parseHistoricalCsv(text:string):string[][]{
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=c;continue}
  if(c==='"'){if(cell||closed)throw new Error('Malformed CSV quoting.');quoted=true}
  else if(c===','){row.push(cell);cell='';closed=false}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);cell='';row=[];closed=false}
  else{if(closed)throw new Error('Malformed CSV trailing content.');cell+=c}
 }
 if(quoted)throw new Error('Unclosed CSV quote.');if(cell||row.length||closed){row.push(cell);rows.push(row)}return rows;
}
const column=(n:number)=>{let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s};
const money=(raw:string)=>{if(!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(raw.trim()))return null;const n=Math.round(Number(raw.replace(/[$,]/g,''))*100);return Number.isSafeInteger(n)?n:null};
const date=(raw:string,year:number)=>{const m=raw.trim().match(/^(\d{1,2})\s+(January|Jan|enero|ene|February|Feb|febrero)$/i);if(!m)return null;const month=/^(jan|ene)/i.test(m[2])?'01':'02',v=`${year}-${month}-${m[1].padStart(2,'0')}`;return strictCalendarDate(v)?v:null};
export function normalizeHistoricalImport(input:{rawBase64:string;filename:string;year:number;currency:string;propertyId:string;actor:{id:string;name:string}},now:string):HistoricalImport{
 if(input.year!==2025||input.currency!=='MXN')throw new Error('This reviewed source adapter requires confirmed year 2025 and currency MXN.');
 if(!input.filename||input.filename.length>240||!/^[A-Za-z0-9+/]*={0,2}$/.test(input.rawBase64))throw new Error('Invalid source metadata or encoding.');
 const bytes=Buffer.from(input.rawBase64,'base64');if(!bytes.length||bytes.length>250_000||bytes.toString('base64')!==input.rawBase64)throw new Error('Source must be canonical base64, at most 250 KB.');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),rows=parseHistoricalCsv(text.replace(/^\uFEFF/,''));
 if(rows.length<3||rows.length>2000||rows.some(r=>r.length!==57)||rows[0][0]!=='Ingresos recepción'||rows[0][32]!=='Ingresos bar'||rows[1][2]!=='Terminal Mercado Pago'||rows[1][33]!=='iZettle')throw new Error('Unsupported CSV layout. Use the reviewed Apapacho Jan–Feb source layout.');
 const hash=createHash('sha256').update(bytes).digest('hex'),warnings:HistoricalWarning[]=[],candidates=new Map<string,Map<HistoricalMetric,SourceCell[]>>();
 const cell=(r:number,c:number):SourceCell=>({cell:`${column(c)}${r+1}`,raw:rows[r][c]});
 const add=(d:string,key:HistoricalMetric,r:number,c:number)=>{if(!candidates.has(d))candidates.set(d,new Map());const map=candidates.get(d)!;map.set(key,[...(map.get(key)??[]),cell(r,c)])};
 const known=(cells:SourceCell[]):HistoricalValue=>{const numbers=cells.map(x=>money(x.raw)),unique=new Set(numbers.filter(x=>x!==null));if(unique.size>1)return{cents:null,status:'CONFLICT',evidence:cells,reason:'Overlapping source cells disagree.'};if(numbers.some(n=>n===null)||!numbers.length)return{cents:null,status:'UNKNOWN',evidence:cells,reason:'Missing or invalid source amount.'};return{cents:numbers[0],status:'RECORDED',evidence:cells}};
 for(let r=2;r<rows.length;r++){
  const d=date(rows[r][0],input.year);if(d){for(const [key,c] of [['receptionBankCard',1],['receptionCard',2],['receptionCash',3],['receptionNetCard',6]] as const)add(d,key,r,c);const net=[5,6,3].map(c=>money(rows[r][c])),total=money(rows[r][10]);if(net.every(n=>n!==null)&&total!==null&&net.reduce<number>((a,b)=>a+b!,0)!==total)warnings.push({code:'TOTAL_COMPONENT_CONFLICT',detail:'Reported Reception net total conflicts with listed components.',cells:[5,6,3,10].map(c=>cell(r,c).cell)})}
  const b=date(rows[r][32],input.year);if(b)for(const [key,c] of [['barCard',33],['barNetCard',34],['barCash',36]] as const)add(b,key,r,c);
  if(r>=55){const w=date(rows[r][1],input.year);if(w){add(w,'receptionCard',r,2);add(w,'receptionCash',r,3)}const wb=date(rows[r][6],input.year);if(wb){add(wb,'barCard',r,7);add(wb,'barCash',r,8)}}
 }
 const days=[...candidates.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([d,fields])=>{const metrics:Partial<Record<HistoricalMetric,HistoricalValue>>={};for(const [k,cells]of fields){metrics[k]=known(cells);if(metrics[k]!.status==='CONFLICT')warnings.push({code:'DUPLICATE_VALUE_CONFLICT',detail:`${d}: ${k} has conflicting historical values.`,cells:cells.map(x=>x.cell)})}
  const derive=(key:HistoricalMetric,parts:HistoricalMetric[])=>{const vs=parts.map(k=>metrics[k]),complete=vs.every(v=>v?.cents!==null&&v?.cents!==undefined),conflicted=vs.some(v=>v?.status==='CONFLICT');metrics[key]={cents:complete?vs.reduce((n,v)=>n+v!.cents!,0):null,status:complete?'DERIVED':conflicted?'CONFLICT':'UNKNOWN',evidence:vs.flatMap(v=>v?.evidence??[]),reason:'Sum of listed components only; missing or conflicting components prevent a total.'}};
  derive('receptionCollections',['receptionBankCard','receptionCard','receptionCash']);derive('barReceipts',['barCard','barCash']);return{date:d,metrics}});
 // Summary cells are diagnostics, never additional daily transactions.
 const totalRow=rows.findIndex(r=>r[0]==='Total');if(totalRow>=0){const netDays=rows.map((r,i)=>({r,i})).filter(({r})=>date(r[32],input.year));const sum=netDays.reduce((n,{r})=>n+(money(r[34])??0),0);if(netDays.every(({r})=>money(r[34])!==null)&&money(rows[totalRow][34])!==sum)warnings.push({code:'SUMMARY_CONFLICT',detail:'Bar reported net summary differs from daily rows; summary excluded.',cells:[cell(totalRow,34).cell,...netDays.map(({i})=>cell(i,34).cell)]})}
 const expenses:HistoricalImport['expenses']=[];for(const [family,c]of [['BAR_CASH_A',12],['BAR_CASH_B',17],['RECEPTION_CASH',22],['NOTEBOOK_CASH',27],['CARD',38]] as const){for(let r=1;r<rows.length;r++){const rawDate=rows[r][c];if(!rawDate||rawDate==='Total')continue;const d=date(rawDate,input.year);if(!d){if(money(rows[r][c+2])===null||!rows[r][c+1])continue;warnings.push({code:'EXPENSE_DATE_UNKNOWN',detail:'Expense date is not established; line retained without a canonical date.',cells:[cell(r,c).cell]})}expenses.push({id:`${hash}:${family}:${r+1}`,family,date:d,rawDate,description:rows[r][c+1],amount:known([cell(r,c+2)])})}}
 warnings.push({code:'EXPENSE_SCOPE_UNESTABLISHED',detail:'Expense lists may overlap. Category summaries are not row-level tags. No combined expense total, completeness, profit or current-taxonomy mapping is established.',cells:['M1','R1','W1','AB1','AM1']},{code:'METRIC_BASIS',detail:'Reception is historical collections, not Cloudbeds earned room revenue. Bar processor/cash fields have no proven current Parrot-equivalent basis.',cells:['A1','AG1']},{code:'LEGACY_SUMMARIES',detail:'Unlabeled totals, August balance labels, percentage assumptions and category summaries are raw claims only, not benchmark inputs.',cells:['AX3','AX9','J37','AS23']});
 return{id:`${hash}:2025:MXN:apapacho-csv-v1`,sourceHash:hash,filename:input.filename,rawBase64:input.rawBase64,importedAt:now,actor:input.actor,propertyId:input.propertyId,year:2025,currency:'MXN',metadataBasis:'Mario confirmed all source dates 2025 and amounts MXN; Reception retained as collections.',normalizationVersion:'apapacho-csv-v1',days,expenses,warnings};
}
export function appendHistoricalImport(current:HistoricalStore,incoming:HistoricalImport){const existing=current.imports.find(x=>x.id===incoming.id);if(existing)return{state:current,created:false,source:existing};return{state:{version:1 as const,imports:[...current.imports,incoming]},created:true,source:incoming}}
