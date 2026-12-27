"use client";
import {useMemo,type KeyboardEvent} from "react";
import {dotPitch,prepareDotGrid} from "./world-guest-map/dot-cells";
import countries from "./world-guest-map/countries.json";
import type {WorldGuestMapSummary,MapGeometryProps} from "./WorldGuestMapPresentation";
import styles from "./WorldGuestMap.module.css";

const dotGrid=prepareDotGrid(countries);
const shapes=new Map(countries.map(country=>[country.code,country]));
const codeFor=(code:string|null)=>code?.toUpperCase()??"";
const guests=(count:number)=>`${count} guest${count===1?"":"s"}`;
type CountryRow=WorldGuestMapSummary["countries"][number];
type CountryShape=typeof countries[number];
type Mapped={row:CountryRow;shape:CountryShape};
type Point=readonly number[];
type MapCallout=Mapped & {x:number;y:number;width:number;height:number;end:Point};
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const pointToLine=([x,y]:Point,a:Point,b:Point)=>{
 const dx=b[0]-a[0],dy=b[1]-a[1];
 const t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
 return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
};
const turn=(a:Point,b:Point,c:Point)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const linesMeet=(a:Point,b:Point,c:Point,d:Point)=>
 (turn(a,b,c)*turn(a,b,d)<0&&turn(c,d,a)*turn(c,d,b)<0)||
 pointToLine(a,c,d)<1||pointToLine(b,c,d)<1||pointToLine(c,a,b)<1||pointToLine(d,a,b)<1;

// Clip the segment against a padded text box, including grazing an edge.
function hitsBox(a:Point,b:Point,box:MapCallout,pad:number){
 let start=0,stop=1;
 for(let axis=0;axis<2;axis++){
  const min=(axis?box.y:box.x)-pad,max=min+(axis?box.height:box.width)+2*pad;
  const delta=b[axis]-a[axis];
  if(!delta){if(a[axis]<min||a[axis]>max)return false;continue;}
  const t=(min-a[axis])/delta,u=(max-a[axis])/delta;
  start=Math.max(start,Math.min(t,u));stop=Math.min(stop,Math.max(t,u));
  if(start>stop)return false;
 }
 return true;
}
function conflicts(a:MapCallout,b:MapCallout){
 return (a.x<b.x+b.width+4&&a.x+a.width+4>b.x&&a.y<b.y+b.height+4&&a.y+a.height+4>b.y)||
  hitsBox(a.shape.anchor,a.end,b,3)||hitsBox(b.shape.anchor,b.end,a,3)||
  linesMeet(a.shape.anchor,a.end,b.shape.anchor,b.end);
}

// Project to the facing edge. The drawn segment is exactly the one checked below.
function place(item:Mapped,x:number,y:number,width:number,height:number):MapCallout{
 const [ax,ay]=item.shape.anchor;
 const end=ax<x||ax>x+width
  ?[ax<x?x:x+width,clamp(ay,y+7,y+height-7)]
  :[clamp(ax,x+5,x+width-5),ay<y?y:y+height];
 return {...item,x,y,width,height,end};
}

// SVG coordinates on the fixed 900 × 390 map. No placement can bypass this limit.
const maxLeader=112,rowPitch=23;
function options(item:Mapped,mapped:Mapped[],clearance=2.25){
 const [ax,ay]=item.shape.anchor,choices:{label:MapCallout;cost:number}[]=[];
 const textWidth=Math.max(28,Math.ceil(item.row.name.toUpperCase().length*7.2)+10);
 const height=18,width=textWidth+String(item.row.count).length*11+6;
 for(let y=6;y+height<=385;y+=rowPitch)for(let x=6;x<895-width;x+=8){
   if(y>ay+maxLeader||y+height<ay-maxLeader||x>ax+maxLeader||x+width<ax-maxLeader)continue;

   const label=place(item,x,y,width,height),len=distance(item.shape.anchor,label.end);
   if(len>maxLeader||mapped.some(({shape})=>hitsBox(shape.anchor,shape.anchor,label,6)||
     (shape!==item.shape&&pointToLine(shape.anchor,item.shape.anchor,label.end)<Math.min(clearance,distance(shape.anchor,item.shape.anchor)*.95))))continue;
   // Leave other markers room to escape a tight cluster.
   const crowd=mapped.reduce((sum,{shape})=>{
    if(shape===item.shape)return sum;
    const [cx,cy]=shape.anchor;
    return sum+Math.max(0,55-Math.hypot(cx-clamp(cx,x,x+width),cy-clamp(cy,y,y+height)));
   },0);
   choices.push({label,cost:len+crowd*.55+Math.abs(y+height/2-ay)*.08+Math.abs(x+width/2-ax)*.15});
 }
 return choices.sort((a,b)=>a.cost-b.cost).map(c=>c.label);
}

function layoutCallouts(rows:CountryRow[]){
 const mapped=rows.flatMap(row=>{const shape=shapes.get(codeFor(row.code));return shape?[{row,shape}]:[]});
 const all=mapped.map(item=>({item,slots:options(item,mapped),priority:0}));
 let best:MapCallout[]=[];
 // Retry with previously blocked markers first. Bound the effort on very large rosters.
 for(let pass=0;pass<(mapped.length>50?1:6);pass++){
  const candidates=all.map(source=>({...source,source}));
  const labels:MapCallout[]=[];
  // Give the most constrained markers first choice and remove unusable slots.
  while(candidates.length){
   candidates.sort((a,b)=>b.priority-a.priority||a.slots.length-b.slots.length||a.item.shape.code.localeCompare(b.item.shape.code));
   const current=candidates.shift()!,next=current.slots[0];
   if(!next){current.source.priority++;continue;}
   labels.push(next);
   for(const other of candidates){
    if(other.slots.length&&distance(next.shape.anchor,other.item.shape.anchor)<next.width+other.slots[0].width+2*(maxLeader+rowPitch))
     other.slots=other.slots.filter(label=>!conflicts(label,next));
   }
  }
  if(labels.length>best.length)best=labels;
  if(best.length===mapped.length)break;
 }
 // If a cluster is physically too dense, keep every country in the ranking.
 // Selecting a crowded-out country swaps only the labels blocking its local slot.
 const preferred=new Map(all.map(({item,slots})=>[item.shape,slots[0]??options(item,mapped,.5)[0]]));
 return {preferred,labels:best.sort((a,b)=>a.shape.anchor[1]-b.shape.anchor[1])};
}

function CountryCallout({label,kind,active}:{label:MapCallout;kind:"country"|"compact"|"selected";active:boolean}){
 const {row,shape,x,y,end,width,height}=label,[anchorX,anchorY]=shape.anchor;
 return <g className={`${styles.callout} ${kind==="selected"?styles.selectedCallout:kind==="compact"?styles.compactCallout:styles.desktopCallout} ${active?styles.activeCallout:""}`} data-map-callout={kind==="compact"?undefined:shape.code} data-callout-kind={kind} aria-hidden="true" pointerEvents="none">
  <path d={[shape.anchor,[(anchorX+end[0])/2,(anchorY+end[1])/2],end].map((point,index)=>`${index?"L":"M"}${point.join(",")}`).join("")}/>
  <circle cx={anchorX} cy={anchorY} r="2.5"/>
  <rect x={x} y={y} width={width} height={height} rx="3"/>
  <text data-callout-name x={x+4} y={y+13}>{row.name}</text>
  <text className={styles.calloutCount} data-callout-count x={x+width-4} textAnchor="end" y={y+14}>{row.count}</text>
 </g>;
}

export function WorldGuestMapGeometry({selectionOnly,id,ranked,active,activate,rows}:MapGeometryProps){
 const represented=new Map(ranked.filter(row=>row.code).map(row=>[codeFor(row.code),row]));
 const membership=Array.from(represented.keys()).sort().join(",");
 const dots=useMemo(()=>dotGrid(new Set(membership.split(","))),[membership]);
 const shape=active?shapes.get(codeFor(active.code)):undefined;
 const selectedRow=selectionOnly?active:undefined;
 const {preferred,labels}=useMemo(()=>layoutCallouts(selectionOnly?(selectedRow?[selectedRow]:[]):rows??[]),[selectionOnly,selectedRow,rows]);
 const selected=shape&&preferred.get(shape);
 const annotations=selected&&!labels.some(label=>label.shape===shape)
  ?[...labels.filter(label=>!conflicts(label,selected)),selected]:labels;
 const annotationHeight=390;
 return (
    <svg className={styles.map} viewBox={`0 0 900 ${annotationHeight}`} role="group" aria-labelledby={`${id}-title ${id}-description`}>
     <title id={`${id}-title`}>Countries represented by current guests</title>
     <desc id={`${id}-description`}>Green dotted countries have guests in the current country projection. Dots show geographic coverage, not individual guests or their locations. {selectionOnly?"Select a country on the map or in the ranked list. Select again to clear.":"Hover or focus a country, or use the ranked list for exact counts. Small territories use a location marker."}</desc>
     <defs aria-hidden="true">
      <pattern id={`${id}-neutral-dots`} data-map-dot-pattern="neutral" width={dotPitch} height={dotPitch} patternUnits="userSpaceOnUse"><circle cx={dotPitch/2} cy={dotPitch/2} r="1.4" className={styles.neutralDots}/></pattern>
      <pattern id={`${id}-represented-dots`} data-map-dot-pattern="represented" width={dotPitch} height={dotPitch} patternUnits="userSpaceOnUse"><circle cx={dotPitch/2} cy={dotPitch/2} r="1.4" className={styles.representedDots}/></pattern>
      {/* Reuse the represented dot pattern as an alpha mask: the light never fills land or sea. */}
      <mask id={`${id}-green-motion`} data-map-motion-mask maskUnits="userSpaceOnUse" x="0" y="0" width="900" height={annotationHeight} style={{maskType:"alpha"}}>
       {countries.filter(country=>represented.has(country.code)).map(country=><path key={country.code} data-motion-country={country.code} d={dots.get(country.code)} fill={`url(#${id}-represented-dots)`}/>)}
      </mask>
      <linearGradient id={`${id}-green-wave`} x1="0" y1="1" x2="0" y2="0">
       <stop offset="0" stopColor="white" stopOpacity="0"/><stop offset=".5" stopColor="white" stopOpacity=".28"/><stop offset="1" stopColor="white" stopOpacity="0"/>
      </linearGradient>
     </defs>
     <g className={styles.graticule} aria-hidden="true">{[100,175,250,325].map(y=><path key={y} d={`M0,${y}H900`}/>)}{[150,300,450,600,750].map(x=><path key={x} d={`M${x},15V370`}/>)}</g>
     {countries.map(country=>{
      const row=represented.get(country.code),isActive=active&&codeFor(active.code)===country.code;
      const interactive=row?{tabIndex:0,role:"button", "aria-label":`${row.name}: ${guests(row.count)}`,"aria-pressed":Boolean(isActive),onFocus:selectionOnly?undefined:()=>activate(country.code),onMouseEnter:selectionOnly?undefined:()=>activate(country.code),onClick:()=>activate(country.code),onKeyDown:(event:KeyboardEvent<SVGGElement>)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();if(!event.repeat)activate(country.code)}}}:{};
      return <g key={country.code} fill={`url(#${id}-${row?"represented":"neutral"}-dots)`} className={`${styles.country} ${row?styles.represented:""} ${isActive?styles.active:""}`} data-map-country={country.code} data-represented={Boolean(row)} {...interactive}>
       {row&&!selectionOnly&&<title>{row.name}: {guests(row.count)}</title>}
       <path data-dot-cells={country.code} d={dots.get(country.code)} stroke="none" pointerEvents="none"/>
       <path d={country.path} fill="transparent" vectorEffect="non-scaling-stroke"/>
      </g>;
     })}
     <g className={styles.motionWave} mask={`url(#${id}-green-motion)`} aria-hidden="true" pointerEvents="none">
      <rect className={styles.waveBand} x="0" y="0" width="900" height="120" fill={`url(#${id}-green-wave)`}/>
     </g>
     {/* Keep small countries tappable without overlaying solid dots on the selection-only map. */}
     <g aria-hidden="true" className={styles.markers}>{ranked.filter(row=>shapes.get(codeFor(row.code))?.small).map(row=>{
      const country=shapes.get(codeFor(row.code))!;
      return <circle key={country.code} data-territory-marker={country.code} cx={country.anchor[0]} cy={country.anchor[1]} r="4" fill={selectionOnly?"transparent":undefined} onMouseEnter={selectionOnly?undefined:()=>activate(country.code)} onClick={()=>activate(country.code)}/>;
     })}</g>
     {annotations.map(label=><CountryCallout key={label.shape.code} label={label} kind={selectionOnly?"selected":"country"} active={label.row===active}/>)}
     {!selectionOnly&&selected&&<CountryCallout label={selected} kind="compact" active/>}
    </svg>
 );
}
