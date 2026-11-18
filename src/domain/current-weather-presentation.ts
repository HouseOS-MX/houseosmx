export type CurrentWeatherIconKind='clear'|'clear-night'|'partly-cloudy'|'partly-cloudy-night'|'overcast'|'fog'|'drizzle'|'rain'|'snow'|'thunder'|'unknown';

/** Current WMO code presentation: https://open-meteo.com/en/docs.
 * Shared by the condition text and decorative icon; never uses forecast data. */
const conditions:Array<{codes:number[];kind:CurrentWeatherIconKind;label:string}>=[
 {codes:[0],kind:'clear',label:'Clear'},
 {codes:[1,2],kind:'partly-cloudy',label:'Partly cloudy'},
 {codes:[3],kind:'overcast',label:'Overcast'},
 {codes:[45,48],kind:'fog',label:'Fog / low visibility'},
 {codes:[51,53,55,56,57],kind:'drizzle',label:'Drizzle'},
 {codes:[61,63,65,66,67],kind:'rain',label:'Rain'},
 {codes:[71,73,75,77],kind:'snow',label:'Wintry precipitation'},
 {codes:[80,81,82],kind:'rain',label:'Rain showers'},
 {codes:[85],kind:'snow',label:'Snow showers'},
 {codes:[86],kind:'snow',label:'Heavy snow showers'},
 {codes:[95,96,97,99],kind:'thunder',label:'Thunderstorms'},
];

export function currentWeatherPresentation(code:unknown,isDay?:number):{kind:CurrentWeatherIconKind;label:string}{
 const condition=typeof code==='number'&&Number.isInteger(code)?conditions.find(value=>value.codes.includes(code)):undefined;
 if(!condition)return {kind:'unknown',label:'Weather unavailable'};
 // Moon shapes require explicit provider night evidence. The ordinary sun/cloud
 // shapes are generic condition symbols when the existing source has no phase.
 const kind=isDay===0&&condition.kind==='clear'?'clear-night':isDay===0&&condition.kind==='partly-cloudy'?'partly-cloudy-night':condition.kind;
 return {kind,label:condition.label};
}
