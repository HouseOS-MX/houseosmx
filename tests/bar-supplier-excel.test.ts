import {describe,expect,it} from 'vitest';
import Excel from 'exceljs';
import {supplierOrderWorkbook,SUPPLIER_EXCEL_MIME} from '@/domain/bar-supplier-excel';
import type {BarOrder,BarOrderLine} from '@/domain/bar-replenishment';
import {supplierOrderExport} from '@/domain/bar-purchases';

const line=(patch:Partial<BarOrderLine>={}):BarOrderLine=>({uuid:'internal-supply-uuid',supplyId:'internal-source-id',name:'Synthetic lager',current:3.25,par:16,quantity:12.75,unit:'boxes',unitCost:233.16,estimatedAmount:3031.08,reason:null,warnings:['PHYSICAL COUNT REQUIRED'],purchaseQuantity:13,purchaseUnit:'boxes',outstanding:0,purchaseAmount:3031.08,purchaseWarning:null,costUnitConfirmed:true,supplier:{uuid:'internal-supplier-uuid',name:'Synthetic supplier'},...patch});
const order=(lines=[line()]):BarOrder=>({id:'2026-11-17',deliveryDate:'2026-11-17',status:'DRAFT',sourceAsOf:'2026-11-13T00:45:28.291Z',sourceFreshness:'STALE',standardRevision:110,createdAt:'2026-11-12T21:43:54Z',history:[],sales:{startDate:'2026-11-09',endDate:'2026-11-12',units:850,confirmedDays:4,requiredDays:4,asOf:null,warning:'Supply consumption unavailable'},lines});
async function opened(value=order(),key='id:internal-supplier-uuid'){
 const result=await supplierOrderWorkbook(value,key),book=new Excel.Workbook();await book.xlsx.load(result.bytes as any);return{...result,book,sheet:book.worksheets[0]};
}
const cells=(sheet:Excel.Worksheet)=>sheet.getSheetValues().flatMap(row=>Array.isArray(row)?row:[]).filter(v=>v!==undefined&&v!==null);
describe('saved supplier Excel presentation',()=>{
 it('writes a real one-sheet XLSX with literal date, readable formatting, frozen header and one-page-wide print setup',async()=>{
  const {bytes,mime,fileName,book,sheet}=await opened();expect(Array.from(bytes.slice(0,2))).toEqual([80,75]);expect(mime).toBe(SUPPLIER_EXCEL_MIME);expect(fileName).toBe('house-os-order-2026-11-17-Synthetic-supplier-1.xlsx');expect(book.worksheets).toHaveLength(1);
  expect(sheet.getCell('A3').value).toBe('Delivery · Tuesday, 17 November 2026');expect(sheet.getCell('A3').type).toBe(Excel.ValueType.String);expect(sheet.getCell('A4').value).toContain('DRAFT · Review before placing');expect(sheet.getCell('A5').value).toContain('12 Nov 2026, 18:45 CDMX');expect(sheet.getCell('A5').value).toContain('LAST CONFIRMED');
  expect(sheet.getColumn(1).width).toBe(42);expect(sheet.getColumn(5).width).toBe(23);expect(sheet.getRow(8).height).toBe(32);expect(sheet.getCell('A8').font.bold).toBe(true);expect(sheet.getCell('D9').numFmt).toContain('#,##0.00');expect(sheet.getCell('E9').numFmt).toContain('MX$');expect(sheet.views[0]).toMatchObject({state:'frozen',ySplit:8});expect(sheet.pageSetup).toMatchObject({fitToWidth:1,fitToHeight:0,orientation:'landscape',printArea:'A1:E10'});
 });
 it('uses frozen saved quantities/amounts without recalculating PAR, omits zeros and matches existing supplier export math',async()=>{
  const value=order([line({current:9999,par:1}),line({uuid:'zero',name:'Synthetic zero',quantity:0,purchaseQuantity:0,purchaseAmount:0})]),before=JSON.stringify(value),{sheet}=await opened(value);
  expect(sheet.getCell('B9').value).toBe(13);expect(sheet.getCell('D9').value).toBe(233.16);expect(sheet.getCell('E9').value).toBe(3031.08);expect(sheet.getCell('E10').value).toBe(3031.08);expect(cells(sheet)).not.toContain('Synthetic zero');expect(cells(sheet).join(' ')).not.toMatch(/internal-supply|internal-source|internal-supplier/);expect(supplierOrderExport(value,'id:internal-supplier-uuid').text).toContain('13\tboxes\t233.16\t3031.08');expect(JSON.stringify(value)).toBe(before);
 });
 it('retains needed unknown and uncosted items explicitly and labels the known subtotal incomplete',async()=>{
  const {sheet}=await opened(order([line(),line({uuid:'unknown-unit',name:'Synthetic unconfirmed spirit',quantity:3.31,purchaseQuantity:null,purchaseUnit:null,purchaseAmount:null,purchaseWarning:'Purchasing presentation unconfirmed'}),line({uuid:'uncosted',name:'Synthetic uncosted bottles',quantity:1.1,purchaseQuantity:2,purchaseUnit:'bottles',purchaseAmount:null,unitCost:null})]));
  const text=cells(sheet).join(' ');expect(text).toContain('KNOWN SUBTOTAL · INCOMPLETE ESTIMATE');expect(text).toContain('REVIEW NEEDED');expect(text).toContain('Synthetic unconfirmed spirit');expect(text).toContain('Synthetic uncosted bottles');expect(text).toContain('Unavailable');expect(sheet.getCell('E11').value).toBe(3031.08);expect(text).not.toContain('ESTIMATED SUPPLIER TOTAL');
 });
 it('shows unavailable rather than zero when every needed cost is unknown, and retains unknown quantity',async()=>{
  const {sheet}=await opened(order([line({quantity:null,purchaseQuantity:null,purchaseUnit:null,purchaseAmount:null,unitCost:null,reason:'Usable current stock unconfirmed'})]));
  expect(cells(sheet)).toContain('Unavailable');expect(cells(sheet).join(' ')).toContain('Usable current stock unconfirmed');expect(cells(sheet).join(' ')).toContain('INCOMPLETE ESTIMATE');
 });
 it('allows a genuine zero saved requirement without clutter or fabricated review failures',async()=>{
  const {sheet}=await opened(order([line({quantity:0,purchaseQuantity:0,purchaseAmount:0})]));expect(cells(sheet)).toContain('No positive quantities in this saved supplier review.');expect(cells(sheet)).not.toContain('REVIEW NEEDED');expect(sheet.getCell('E10').value).toBe(0);
 });
 it('does not turn a guarded unknown purchase quantity into zero even when an observed PAR gap is zero',async()=>{
  const {sheet}=await opened(order([line({quantity:0,purchaseQuantity:null,purchaseAmount:null,purchaseWarning:'Inventory population is incomplete; review missing coverage before ordering.'})]));expect(cells(sheet).join(' ')).toContain('Inventory population is incomplete');expect(cells(sheet).join(' ')).toContain('INCOMPLETE ESTIMATE');expect(cells(sheet)).toContain('Unavailable');expect(cells(sheet)).not.toContain('No positive quantities in this saved supplier review.');
 });
 it('keeps historical placed status and quantities, isolates supplier identities and sanitizes filenames',async()=>{
  const value=order([line({supplier:{uuid:'internal-supplier-uuid',name:'../Bad:Supplier/?'}}),line({uuid:'other-product',name:'Other supplier product',supplier:{uuid:'other-supplier',name:'Another supplier'}})]);value.status='PART_RECEIVED';
  const {sheet,fileName}=await opened(value);expect(fileName).not.toMatch(/[/:?\\]/);expect(fileName).toContain('Bad-Supplier');expect(sheet.getCell('A4').value).toContain('PART_RECEIVED · Original saved order');expect(cells(sheet)).not.toContain('Other supplier product');expect(sheet.getCell('B9').value).toBe(13);
 });
 it.each(['=HYPERLINK("https://invalid.example")','+SUM(1,2)','-1+1','@SUM(A1)','\t=1+1'] )('writes dangerous-looking source text as non-executable string: %s',async name=>{
  const {sheet}=await opened(order([line({name,supplier:{uuid:'internal-supplier-uuid',name}})]));for(const address of ['A2','A9']){const cell=sheet.getCell(address);expect(cell.type).toBe(Excel.ValueType.String);expect(cell.formula).toBeUndefined();expect(cell.hyperlink).toBeUndefined();expect(cell.value).toBe(name);}
 });
 it('does not present an unconfirmed price basis as a usable price',async()=>{
  const {sheet}=await opened(order([line({purchaseAmount:null,costUnitConfirmed:false})]));expect(sheet.getCell('D9').value).toBe('Unconfirmed');expect(sheet.getCell('E9').value).toBe('Unavailable');expect(cells(sheet).join(' ')).toContain('INCOMPLETE ESTIMATE');
 });
 it('rejects nonexistent saved supplier groups',async()=>{await expect(supplierOrderWorkbook(order(),'id:missing')).rejects.toThrow('Saved supplier group');});
});
