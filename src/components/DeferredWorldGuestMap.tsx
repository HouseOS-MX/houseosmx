"use client";

import dynamic from "next/dynamic";
import {Component,useEffect,useRef,useState,type ReactNode} from "react";
import {WorldGuestMapPresentation,type WorldGuestMapProps} from "./WorldGuestMapPresentation";
import styles from "./WorldGuestMap.module.css";

function MapPlaceholder({loading=false}:{loading?:boolean}){
 return <div className={`${styles.map} ${styles.mapPlaceholder}`} role="status">{loading?"Loading map shapes…":"Map shapes load when nearby. Country counts are available now."}</div>;
}

const Geometry=dynamic(()=>import("./WorldGuestMapGeometry").then(module=>module.WorldGuestMapGeometry),{ssr:false,loading:()=> <MapPlaceholder loading/>});

class MapBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<div className={`${styles.map} ${styles.mapPlaceholder}`} role="status">Map shapes unavailable. Country counts and source status remain available.</div>:this.props.children;}
}

/** Defers geometry only. The canonical counts, controls and source status never wait for it. */
export function DeferredWorldGuestMap(props:WorldGuestMapProps){
 const map=useRef<HTMLDivElement>(null),[nearby,setNearby]=useState(false);
 useEffect(()=>{
  if(nearby)return;
  if(typeof IntersectionObserver==="undefined"){setNearby(true);return;}
  const target=map.current;if(!target)return;
  let disposed=false;
  const observer=new IntersectionObserver(entries=>{if(!disposed&&entries.some(entry=>entry.isIntersecting)){setNearby(true);observer.disconnect();}},{rootMargin:"200px"});
  observer.observe(target);return()=>{disposed=true;observer.disconnect();};
 },[nearby]);
 return <WorldGuestMapPresentation {...props} selectionOnly onExplore={()=>setNearby(true)} renderMap={geometry=><div ref={map} className={styles.mapViewport} data-deferred-map={nearby?"requested":"waiting"}>
  {nearby?<MapBoundary><Geometry {...geometry}/></MapBoundary>:<><MapPlaceholder/><button type="button" className={styles.loadMap} onClick={()=>setNearby(true)}>Show map shapes</button></>}
 </div>}/>;
}
