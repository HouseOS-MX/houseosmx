"use client";
import {WorldGuestMapPresentation,type WorldGuestMapProps} from "./WorldGuestMapPresentation";
import {WorldGuestMapGeometry} from "./WorldGuestMapGeometry";
export type {WorldGuestMapSummary} from "./WorldGuestMapPresentation";

export function WorldGuestMap(props:WorldGuestMapProps){
 return <WorldGuestMapPresentation {...props} renderMap={geometry=><WorldGuestMapGeometry {...geometry}/>}/>;
}
