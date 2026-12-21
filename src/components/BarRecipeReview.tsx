'use client';
import {useState} from 'react';
import {weeklyReplacement,compareWeeklyStock,sameProduct,validIngredients} from '@/domain/bar-weekly-replacement';
import type {BarOrder,BarSupply,BarOrderIndex,RecipeIngredient,ParrotRecipe} from '@/domain/bar-replenishment';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import table from './BarInventoryThresholdPanel.module.css';
import styles from './BarAlcoholDynamicCost.module.css';

const label=(unit?:string|null)=>unit==='MILLILITER'?'mL':unit==='UNIT'?'units':unit||'';
const fmt=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:3});
const blank=():RecipeIngredient=>({uuid:'',unit:'',supplyId:'',amount:0});

export function BarRecipeReview({items,thresholds,index,order,current,disabled,save}:{
 items:BarSupply[];thresholds:BarInventoryThreshold[];index:BarOrderIndex;order:BarOrder|null;current:boolean;
 disabled:boolean;save?:(recipe:ParrotRecipe)=>void;
}){
 const products=order?.sales.products??[];
 const comparison=order?weeklyReplacement(items,thresholds,order.sales):null;
 const rows=compareWeeklyStock(items,thresholds,index,comparison?.lines??[],current);
 const mismatch=rows.filter(({saved,gap})=>saved?.purchaseQuantity!=null&&gap!=null&&saved.purchaseQuantity!==gap).length;
 const [selected,select]=useState(''),[parts,setParts]=useState([blank()]);
 const product=selected===''?undefined:products[Number(selected)];
 const update=(i:number,part:RecipeIngredient)=>setParts(parts.map((p,j)=>j===i?part:p));
 const below=rows.filter(({gap})=>gap!==null&&gap>0).length;
 if(!items.length)return <p>Current Parrot inventory unavailable. Saved orders are unchanged.</p>;
 return <section aria-label="Sales and stock review">
  <div className="cardhead"><h4>Sales and stock review</h4><span>{below} below PAR · {rows.length} supplies</span></div>
  <p>{!current&&<b>Last reading or incomplete inventory. </b>}Order to PAR uses reported stock before outstanding deliveries. Matched sales are a separate check. Verify open deliveries before buying.</p>
  {order&&order.sales.confirmedDays!==order.sales.requiredDays&&<p role="alert">Unverifiable sales coverage · {order.sales.confirmedDays}/{order.sales.requiredDays} dates confirmed.</p>}
  {comparison&&<p role="status"><b>{mismatch} quantity differences</b> · {comparison.unmatched.length} unlinked products ({fmt(comparison.unmatched.reduce((n,p)=>n+p.quantity,0))} units sold). Review pours and stock counts.</p>}
  {comparison?.unmatched.length?<details><summary>Missing recipe links</summary>{comparison.unmatched.map((p,i)=><p key={i}>{p.name} {p.option?.name} · {fmt(p.quantity)} sold</p>)}</details>:null}
  <div className={table.tableWrap}><table><thead><tr><th>Supply</th><th>Used from sales</th><th>Matched sales · whole units</th><th>On hand / PAR</th><th>Order to PAR</th><th>Outstanding</th><th>Review</th></tr></thead>
  <tbody>{rows.map(({row,saved,gap,warning})=><tr key={row.uuid}>
   <td><b>{row.name}</b><small>{row.purchaseUnit??'Check buying unit'}</small></td>
   <td>{saved?.soldUnits!=null?fmt(saved.soldUnits)+' '+label(saved.usageUnit??saved.presentation?.recipeUnit):'—'}</td>
   <td>{saved?.purchaseQuantity??'—'}</td>
   <td>{Number.isFinite(row.current)&&row.reason!=='Usable current stock unconfirmed'?fmt(row.current):'—'} / {row.par??'—'}</td>
   <td><b>{gap??'—'}</b></td>
   <td>{row.purchaseWarning?.startsWith('Outstanding order unit')?'Check units':row.outstanding}</td>
   <td>{[!saved&&order?'No linked sales':saved?.purchaseQuantity!=null&&gap!=null&&saved.purchaseQuantity!==gap?'Check difference':'',warning,row.warnings.includes('PHYSICAL COUNT REQUIRED')?'Count required':''].filter((s,i,a)=>s&&a.indexOf(s)===i).join(' · ')||'—'}</td>
  </tr>)}</tbody></table></div>
  {order&&<p>A dash means no confirmed figure. The sales check covers {order.sales.startDate} through {order.sales.endDate}, including sales before 7 am Monday.</p>}
  {order&&Boolean(order.sales.recipes?.length)&&<details><summary>Saved recipe links ({order.sales.recipes!.length})</summary>
   {order.sales.recipes!.map((r,i)=><p key={i}><b>{r.name} {r.option?.name}</b> · {products.find(p=>sameProduct(p,r))?.quantity} sold · {r.ingredients.map(part=>(items.find(item=>item.uuid===part.uuid)?.name??part.supplyId)+' '+part.amount+' '+label(part.unit)).join(' + ')} per sale · from {r.from}{r.through?' through '+r.through:''}</p>)}
  </details>}
  {save&&order&&products.length>0&&<details><summary>Link or edit a Parrot recipe</summary>
   <div className={styles.recipe}>
   <p>Use the exact recipe per sale for {order.sales.startDate} through {order.sales.endDate}. Leave variable pours or brand choices unlinked. Saving updates the sales check only. Links carry forward except shots without a recorded selection. Previous versions stay in history.</p>
   <label>Sold product<select aria-label="Sold product" disabled={disabled} value={selected} onChange={e=>{
    const value=e.target.value;select(value);
    const recipe=value!==''?order.sales.recipes?.find(r=>sameProduct(r,products[Number(value)])):null;
    setParts(recipe?.ingredients??[blank()]);
   }}><option value="">Choose product</option>{products.map((p,i)=><option key={i} value={i}>{p.name} · {p.option?.name??p.category} · {p.quantity} sold</option>)}</select></label>
   {product?.category==='Shots'&&!product.option&&<p>This week only. Check that every shot used the same supply before saving.</p>}
   {product&&parts.map((part,i)=><div key={i} className={styles.ingredient}>
    <label>Parrot supply<select aria-label={'Supply '+(i+1)} value={part.uuid} disabled={disabled} onChange={e=>{
     const item=items.find(s=>s.uuid===e.target.value);
     update(i,{...blank(),uuid:item?.uuid??'',supplyId:item?.supplyId??'',unit:item?.recipeUnit??''});
    }}><option value="">Choose supply</option>{items.map(s=><option key={s.uuid} value={s.uuid} disabled={!s.recipeUnit||!s.supplyId||!s.presentationToRecipeMultiplier}>{s.name} · {s.supplyId}</option>)}</select></label>
    <label>{label(part.unit)||'Amount'} per sale<input aria-label={'Amount '+(i+1)} type="number" step="any" min="0" inputMode="decimal" disabled={!part.uuid||disabled} value={part.amount||''} onChange={e=>update(i,{...part,amount:Number(e.target.value)})}/></label>
    {part.amount>0&&<span>{fmt(part.amount*product.quantity)} {label(part.unit)} used</span>}
    {parts.length>1&&<button className="btn" disabled={disabled} onClick={()=>setParts(parts.filter((_,j)=>j!==i))}>Remove ingredient</button>}
   </div>)}
   {product&&<div className="actions"><button className="btn" disabled={disabled||parts.length>=50} onClick={()=>setParts([...parts,blank()])}>Add ingredient</button>
    <button className="btn primary" disabled={disabled||!validIngredients(parts,items)} onClick={()=>save({name:product.name,category:product.category,option:product.option,from:order.sales.startDate,ingredients:parts})}>Save recipe and update draft</button></div>}
   </div>
  </details>}
 </section>;
}
