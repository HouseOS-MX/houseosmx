/** Explicit aggregate response for isolated display tests. Unprovided sections
 * remain unavailable; this does not establish healthy or empty operational work. */
export function overviewFixture(date,asOf,parts={}){
 const unknown={state:'UNAVAILABLE',asOf:null,source:'Synthetic evidence not supplied',data:null};
 return {ok:true,propertyId:'8335835769864192',operatingDate:date,operatingDateConfirmed:true,calendarDate:date,asOf,weatherAllowed:false,...Object.fromEntries(['condition','context','programming','coverage','countries','map','today','yesterday','experience','priorities'].map(key=>[key,{...unknown}])),...parts};
}
export function dobOverview(coverage,date='2026-10-03'){
 const c=coverage.dobCoverage,asOf=c.populationAsOf??'2026-10-03T13:00:00Z';
 return overviewFixture(date,asOf,{context:{state:'INCOMPLETE',asOf,source:'Synthetic current DOB population',data:{turnovers:null,awaitingVerification:null,birthdays:null,birthdayDate:date,dobCoverage:c}}});
}
