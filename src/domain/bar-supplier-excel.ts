import {barMoney,supplierGroups} from './bar-purchases';
import type {BarOrder,BarOrderLine} from './bar-replenishment';

export const SUPPLIER_EXCEL_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const currency='"MX$" #,##0.00;[Red]("MX$" #,##0.00)';
const number=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
// All source text is assigned as literal strings, never formulas or hyperlink objects.
const text=(value:unknown)=>String(value??'Unknown').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
const filePart=(value:string)=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64)||'supplier';
const needed=(line:BarOrderLine)=>line.purchaseQuantity!==0;
const priced=(line:BarOrderLine)=>number(line.purchaseAmount)&&number(line.unitCost)&&line.costUnitConfirmed!==false;
const delivery=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(`${date}T12:00:00Z`))?new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date(`${date}T12:00:00Z`)):'Unknown delivery date';
const sourceTime=(date:string)=>Number.isFinite(Date.parse(date))?`${new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(date))} CDMX`:'Unknown source time';

/** Read-only presentation of one immutable saved supplier group. Never recompute stock/PAR. */
export async function supplierOrderWorkbook(order:BarOrder,key:string){
 const groups=supplierGroups(order.lines),index=groups.findIndex(group=>group.key===key),group=groups[index];
 if(!group)throw Error('Saved supplier group was not found.');
 const {default:Excel}=await import('exceljs'),workbook=new Excel.Workbook();
 workbook.creator='House OS';
 const sheet=workbook.addWorksheet('Supplier order',{views:[{state:'frozen',ySplit:8,showGridLines:false}],pageSetup:{paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:0.3,right:0.3,top:0.4,bottom:0.4,header:0.15,footer:0.15},printTitlesRow:'1:8'}});
 sheet.columns=[{width:42},{width:12},{width:15},{width:20},{width:23}];
 const mergeRow=(value:string,height=24)=>{const row=sheet.addRow([text(value)]);sheet.mergeCells(row.number,1,row.number,5);row.height=height;return row;};
 const title=mergeRow('HOUSE OS · SUPPLIER ORDER',34);
 title.getCell(1).font={name:'Calibri',size:18,bold:true,color:{argb:'FFF6F3EA'}};
 title.getCell(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF171715'}};
 const supplierName=group.supplier.name||'Unassigned supplier';
 const supplier=mergeRow(supplierName,Math.max(30,Math.ceil(supplierName.length/90)*20));
 supplier.getCell(1).font={name:'Calibri',size:16,bold:true};
 supplier.getCell(1).border={bottom:{style:'medium',color:{argb:'FFFF5A2C'}}};
 mergeRow(`Delivery · ${delivery(order.deliveryDate)}`);
 const status=mergeRow(`${order.status} · ${order.status==='DRAFT'?'Review before placing':'Original saved order · not an additional order'}`);
 status.getCell(1).font={name:'Calibri',size:11,bold:true};
 mergeRow(`Inventory · ${sourceTime(order.sourceAsOf)} · ${order.sourceFreshness==='STALE'?'LAST CONFIRMED':'Confirmed at source time'} · ${order.calculationBasis==='WEEKLY_SALES'?`Sales for ${order.sales.startDate} through ${order.sales.endDate}. ${order.sales.warning}`:order.calculationBasis==='PARROT_STOCK_TO_PAR'?'Parrot stock to full PAR gap; prior recorded orders separate, delivery not inferred.':'Physical stock check required where count date is missing.'}`,32);
 mergeRow(`MXN · Estimated costs, not actual spend.${!group.supplier.uuid?' Supplier identity not retained; verify before placing.':''}`,24);
 if(group.lines.some(line=>line.priceBasis==='HOUSE_OS_BOTTLE_QUOTE'))mergeRow('Madrileña · Confirmed House OS bottle quote; original Parrot price unchanged. Estimated cost only.',28);
 sheet.addRow([]).height=7;
 const header=sheet.addRow(['Product','Quantity','Unit','Unit price MXN','Estimated line total MXN']);header.height=32;
 header.eachCell(cell=>{cell.font={name:'Calibri',size:11,bold:true,color:{argb:'FFF6F3EA'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF171715'}};});
 const required=group.lines.filter(needed),lines=required.filter(line=>number(line.purchaseQuantity)&&line.purchaseQuantity>0&&Boolean(line.purchaseUnit));
 const review=required.filter(line=>!lines.includes(line)||!priced(line));
 for(const line of lines){
  const row=sheet.addRow([text(line.name),line.purchaseQuantity,text(line.purchaseUnit),line.costUnitConfirmed===false?'Unconfirmed':number(line.unitCost)?line.unitCost:'Unavailable',priced(line)?line.purchaseAmount:'Unavailable']);
  row.height=Math.max(28,Math.ceil(text(line.name).length/36)*15);
  row.getCell(2).numFmt='0';row.getCell(4).numFmt=currency;row.getCell(5).numFmt=currency;
  for(let col=1;col<=5;col++)row.getCell(col).border={bottom:{style:'hair',color:{argb:'FFC7C3B9'}}};
 }
 if(!lines.length)mergeRow(review.length?'No confirmed purchasable quantities; review the items below.':'No positive quantities in this saved supplier review.',28);
 const known=lines.filter(priced),subtotal=barMoney(known.reduce((sum,line)=>sum+line.purchaseAmount!,0)),incomplete=review.length>0||Boolean(order.sales?.unmappedProducts?.length);
 const total=sheet.addRow([incomplete?'KNOWN SUBTOTAL · INCOMPLETE ESTIMATE':'ESTIMATED SUPPLIER TOTAL',null,null,null,known.length||!required.length?subtotal:'Unavailable']);
 sheet.mergeCells(total.number,1,total.number,4);total.height=32;total.getCell(5).numFmt=currency;
 total.eachCell(cell=>{cell.font={name:'Calibri',size:11,bold:true};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF6E7DF'}};cell.border={top:{style:'medium',color:{argb:'FFFF5A2C'}}};});
 if(review.length){
  const heading=mergeRow('REVIEW NEEDED · excluded or uncosted items',28);heading.getCell(1).font={name:'Calibri',size:11,bold:true};
  for(const line of review){const reason=[line.purchaseWarning,line.reason,!line.purchaseUnit?'Purchasing unit unconfirmed':null,!priced(line)?'Estimated cost unavailable or unconfirmed':null].filter(Boolean).filter((v,i,all)=>all.indexOf(v)===i).join(' · ');const value=`${text(line.name)} — ${reason||'Saved purchasing quantity unavailable'}`;mergeRow(value,Math.max(30,Math.ceil(value.length/105)*15));}
 }
 sheet.eachRow(row=>row.eachCell({includeEmpty:true},cell=>{cell.font={name:'Calibri',size:11,...cell.font};cell.alignment={vertical:'middle',wrapText:true,...(typeof cell.value==='number'?{horizontal:'right' as const}:{})};}));
 sheet.pageSetup.printArea=`A1:E${sheet.rowCount}`;
 return{bytes:new Uint8Array(await workbook.xlsx.writeBuffer()),mime:SUPPLIER_EXCEL_MIME,fileName:`house-os-order-${filePart(order.deliveryDate)}-${filePart(supplierName)}-${index+1}.xlsx`};
}
