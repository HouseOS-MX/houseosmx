"use client";
import {useMemo,type KeyboardEvent} from "react";
import countries from "./world-guest-map/countries.json";
import type {WorldGuestMapSummary,MapGeometryProps} from "./WorldGuestMapPresentation";
import styles from "./WorldGuestMap.module.css";

const shapes=new Map(countries.map(country=>[country.code,country]));
const codeFor=(code:string|null)=>code?.toUpperCase()??"";
const guests=(count:number)=>`${count} guest${count===1?"":"s"}`;
type CountryRow=WorldGuestMapSummary["countries"][number];
type CountryShape=typeof countries[number];
type MapCallout={row:CountryRow;shape:CountryShape;x:number;y:number;width:number};
type Point=readonly number[];
const calloutHeight=34,calloutGap=8;
const labelWidth=(row:CountryRow)=>Math.max(80,row.name.length*6.8+12);
const verticalLeader=({shape,x,width}:MapCallout)=>shape.anchor[0]>=x&&shape.anchor[0]<=x+width;
const leader=(label:MapCallout):Point[]=>{
 const [anchorX,anchorY]=label.shape.anchor,endX=anchorX<label.x+label.width/2?label.x:label.x+label.width,endY=label.y+11;
 if(verticalLeader(label)){
  const edgeY=anchorY<label.y?label.y-3:label.y+calloutHeight+3;
  const x=Math.max(label.x+6,Math.min(label.x+label.width-6,anchorX));
  return [[anchorX,anchorY],[x,(anchorY+edgeY)/2],[x,edgeY]];
 }
 return [[anchorX,anchorY],[endX+(anchorX<endX?-12:12),endY],[endX,endY]];
};
const intersects=(a:Point,b:Point,c:Point,d:Point)=>{
 const turn=(p:Point,q:Point,r:Point)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
 return turn(a,b,c)*turn(a,b,d)<0&&turn(c,d,a)*turn(c,d,b)<0;
};
const crosses=(a:MapCallout,b:MapCallout)=>{const p=leader(a),q=leader(b);return p.slice(1).some((end,i)=>q.slice(1).some((other,j)=>intersects(p[i],end,q[j],other)))};
const overlaps=(a:MapCallout,b:MapCallout)=>a.x<b.x+b.width+calloutGap&&a.x+a.width+calloutGap>b.x&&a.y<b.y+calloutHeight+calloutGap&&a.y+calloutHeight+calloutGap>b.y;
const covers=(label:MapCallout,[x,y]:Point)=>x>=label.x-5&&x<=label.x+label.width+5&&y>=label.y-5&&y<=label.y+calloutHeight+5;
const crossesText=(a:MapCallout,b:MapCallout)=>{
 const p=leader(a),corners=[[b.x-3,b.y-3],[b.x+b.width+3,b.y-3],[b.x+b.width+3,b.y+calloutHeight+3],[b.x-3,b.y+calloutHeight+3]];
 return p.slice(1).some((end,i)=>corners.some((corner,j)=>intersects(p[i],end,corner,corners[(j+1)%4])));
};

function layoutCallouts(rows:CountryRow[]):MapCallout[]{
 const mapped=rows.flatMap(row=>{const shape=shapes.get(codeFor(row.code));return shape?[{row,shape}]:[]}),labels:MapCallout[]=[];
 // Editorial label lanes use SVG layout space only. Geographic anchors stay untouched.
 const coversMarker=(label:MapCallout)=>mapped.some(other=>covers(label,other.shape.anchor));
 const denseCluster=mapped.filter(({shape})=>shape.anchor[0]>400&&shape.anchor[0]<550&&shape.anchor[1]<145);
 for(const west of [true,false]){
  let group=denseCluster.filter(({shape})=>(shape.anchor[0]<470)===west).sort((a,b)=>a.shape.anchor[1]-b.shape.anchor[1]||a.shape.anchor[0]-b.shape.anchor[0]);
  const makeLane=(edge:number)=>{
   const start=Math.max(8,group.reduce((sum,item)=>sum+item.shape.anchor[1],0)/Math.max(1,group.length)-(group.length-1)*22-12);
   return group.map((item,index)=>({...item,width:labelWidth(item.row),x:west?edge-labelWidth(item.row):edge,y:start+index*44}));
  };
  let lane=makeLane(west?410:540);
  // A fixed column can cover markers just outside the cluster. Give them
  // their own slots and move the column clear of the expanded group.
  const neighbors=mapped.filter(item=>!denseCluster.includes(item)&&lane.some(label=>covers(label,item.shape.anchor)));
  if(neighbors.length){
   group=[...group,...neighbors].sort((a,b)=>a.shape.anchor[1]-b.shape.anchor[1]||a.shape.anchor[0]-b.shape.anchor[0]);
   const anchors=group.map(item=>item.shape.anchor[0]);
   lane=makeLane(west?Math.min(...anchors)-20:Math.max(...anchors)+20);
  }
  // Uncross dense fans by exchanging label slots, without moving any country anchor.
  for(let pass=0;pass<lane.length;pass++)for(let i=0;i<lane.length;i++)for(let j=i+1;j<lane.length;j++)if(crosses(lane[i],lane[j])){const y=lane[i].y;lane[i].y=lane[j].y;lane[j].y=y;}
  // Reposition distant or obstructed slots in the normal map search below.
  labels.push(...lane.filter(label=>{
   const [ax,ay]=label.shape.anchor,[ex,ey]=leader(label)[1];
   return !coversMarker(label)&&Math.hypot(ax-ex,ay-ey)<190;
  }));
 }
 for(const item of mapped.filter(item=>!labels.some(label=>label.shape===item.shape)).sort((a,b)=>a.shape.anchor[1]-b.shape.anchor[1])){
  const width=labelWidth(item.row),[ax,ay]=item.shape.anchor,candidates:MapCallout[]=[];
  for(const dy of [-24,20,-68,64,-112,108])for(const dx of [-width-20,20])candidates.push({...item,width,x:Math.max(8,Math.min(892-width,ax+dx)),y:Math.max(8,Math.min(348,ay+dy))});
  // Search remaining map space rather than silently dropping a country annotation.
  for(let y=8;y<=348;y+=20)for(let x=8;x+width<=892;x+=24)candidates.push({...item,width,x,y});
  const score=(label:MapCallout)=>{const end=leader(label)[1];return Math.hypot(ax-end[0],ay-end[1])+(verticalLeader(label)?25:0)+labels.filter(other=>crosses(label,other)).length*1000};
  const available=candidates.filter(label=>!labels.some(other=>overlaps(label,other)||crossesText(label,other)||crossesText(other,label))&&!coversMarker(label));
  let chosen:MapCallout|undefined,best=Infinity;
  for(const candidate of available){
   const cost=score(candidate);
   if(cost<best){chosen=candidate;best=cost;}
  }
  // An unusually crowded future projection gets additional annotation space, never a top-N cap.
  if(!chosen){const bottom=Math.max(390,...labels.map(label=>label.y+calloutHeight+calloutGap));chosen={...item,width,x:Math.max(8,Math.min(892-width,ax+width+20<=892?ax+20:ax-width-20)),y:bottom};}
  labels.push(chosen);
 }
 return labels;
}

function CountryCallout({label,kind,active}:{label:MapCallout;kind:"country"|"compact";active:boolean}){
 const {row,shape,x,y}=label,[anchorX,anchorY]=shape.anchor;
 return <g className={`${styles.callout} ${kind==="compact"?styles.compactCallout:styles.desktopCallout} ${active?styles.activeCallout:""}`} data-map-callout={kind==="compact"?undefined:shape.code} data-callout-kind={kind} aria-hidden="true" pointerEvents="none">
  <path d={leader(label).map((point,index)=>`${index?"L":"M"}${point.join(",")}`).join("")}/>
  <circle cx={anchorX} cy={anchorY} r="2.5"/>
  <rect x={x} y={y} width={label.width} height={calloutHeight} rx="3"/>
  <text data-callout-name x={x+4} y={y+11}>{row.name}</text>
  <text className={styles.calloutCount} data-callout-count x={x+4} y={y+29}>{kind==="compact"?guests(row.count):row.count}</text>
 </g>;
}

export function WorldGuestMapGeometry({id,ranked,active,activate,rows}:MapGeometryProps){
 const represented=new Map(ranked.filter(row=>row.code).map(row=>[codeFor(row.code),row]));
 const shape=active?shapes.get(codeFor(active.code)):undefined;
 const labelX=shape?Math.min(710,Math.max(18,shape.anchor[0]+(shape.anchor[0]>650?-170:28))):0;
 const labelY=shape?Math.min(340,Math.max(28,shape.anchor[1]-34)):0;
 const annotations=useMemo(()=>layoutCallouts(rows??[]),[rows]);
 const annotationHeight=Math.max(390,...annotations.map(label=>label.y+calloutHeight+8));
 return (
    <svg className={styles.map} viewBox={`0 0 900 ${annotationHeight}`} role="group" aria-labelledby={`${id}-title ${id}-description`}>
     <title id={`${id}-title`}>Countries represented by current guests</title>
     <desc id={`${id}-description`}>Green dotted countries have guests in the current country projection. Dots show geographic coverage, not individual guests or their locations. Hover or focus a country, or use the ranked list for exact counts. Small territories use a location marker.</desc>
     <defs aria-hidden="true">
      <pattern id={`${id}-neutral-dots`} data-map-dot-pattern="neutral" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.7" className={styles.neutralDots}/></pattern>
      <pattern id={`${id}-represented-dots`} data-map-dot-pattern="represented" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.7" className={styles.representedDots}/></pattern>
      {/* Reuse the represented dot pattern as an alpha mask: the light never fills land or sea. */}
      <mask id={`${id}-green-motion`} data-map-motion-mask maskUnits="userSpaceOnUse" x="0" y="0" width="900" height={annotationHeight} style={{maskType:"alpha"}}>
       {countries.filter(country=>represented.has(country.code)).map(country=><path key={country.code} data-motion-country={country.code} d={country.path} fill={`url(#${id}-represented-dots)`}/>)}
      </mask>
      <linearGradient id={`${id}-green-wave`} x1="0" y1="1" x2="0" y2="0">
       <stop offset="0" stopColor="white" stopOpacity="0"/><stop offset=".5" stopColor="white" stopOpacity=".28"/><stop offset="1" stopColor="white" stopOpacity="0"/>
      </linearGradient>
     </defs>
     <g className={styles.graticule} aria-hidden="true">{[100,175,250,325].map(y=><path key={y} d={`M0,${y}H900`}/>)}{[150,300,450,600,750].map(x=><path key={x} d={`M${x},15V370`}/>)}</g>
     {countries.map(country=>{
      const row=represented.get(country.code),isActive=active&&codeFor(active.code)===country.code;
      const interactive=row?{tabIndex:0,role:"button", "aria-label":`${row.name}: ${guests(row.count)}`,"aria-pressed":Boolean(isActive),onFocus:()=>activate(country.code),onMouseEnter:()=>activate(country.code),onClick:()=>activate(country.code),onKeyDown:(event:KeyboardEvent<SVGPathElement>)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();activate(country.code)}}}:{};
      return <path key={country.code} d={country.path} fill={`url(#${id}-${row?"represented":"neutral"}-dots)`} className={`${styles.country} ${row?styles.represented:""} ${isActive?styles.active:""}`} data-map-country={country.code} data-represented={Boolean(row)} {...interactive}>{row&&<title>{row.name}: {guests(row.count)}</title>}</path>;
     })}
     <g className={styles.motionWave} mask={`url(#${id}-green-motion)`} aria-hidden="true" pointerEvents="none">
      <rect className={styles.waveBand} x="0" y="0" width="900" height="120" fill={`url(#${id}-green-wave)`}/>
     </g>
     <g aria-hidden="true" className={styles.markers}>{ranked.filter(row=>shapes.get(codeFor(row.code))?.small).map(row=>{
      const country=shapes.get(codeFor(row.code))!;
      return <circle key={country.code} data-territory-marker={country.code} cx={country.anchor[0]} cy={country.anchor[1]} r="4" onMouseEnter={()=>activate(country.code)} onClick={()=>activate(country.code)}/>;
     })}</g>
     {annotations.map(label=><CountryCallout key={label.shape.code} label={label} kind="country" active={label.row===active}/>)}
     {shape&&active&&<CountryCallout label={{row:active,shape,x:labelX,y:labelY,width:154}} kind="compact" active/>}
    </svg>
 );
}
