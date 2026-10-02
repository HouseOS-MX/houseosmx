export const NATIONALITY_REPORT_POLICY="Explicit nationality is used when known. Residence country is the fallback. Each current in-house guest is counted once.";
export type NationalityReport={
  metadata:{
    reportType:"NATIONALITY";
    property:{id:string;name:string};
    operatingDate:string;
    generatedAt:string;
    sourceTimestamp:string;
    sourceConfirmedAt:string;
    sourceRevision:number;
    sourceStatus:"LIVE"|"PARTIAL";
    populationCompleteness:"COMPLETE"|"PARTIAL";
    enumeratedGuests:number;
    limitation:string|null;
  };
  summary:{totalGuests:number;representedGuests:number;unresolvedGuests:number;coveragePct:number|null;uniqueCountries:number};
  countries:Array<{code:string|null;name:string;count:number;percentOfRepresented:number}>;
};
export const nationalityPercent=(value:number|null)=>value===null?"N/A":`${value.toFixed(1)}%`;
export function nationalitySummaryRows(report:NationalityReport):Array<[string,string|number]>{
  const s=report.summary;
  return[["Guests in house",s.totalGuests],["Country context known",s.representedGuests],["Unresolved",s.unresolvedGuests],["Coverage",nationalityPercent(s.coveragePct)],["Countries represented",s.uniqueCountries]];
}
export function nationalityCsvRows(report:NationalityReport):Array<Array<string|number>>{
  return[["Metric","Value"],...nationalitySummaryRows(report),["Operating date",report.metadata.operatingDate],["Source status",report.metadata.sourceStatus],["Population completeness",report.metadata.populationCompleteness],["Policy",NATIONALITY_REPORT_POLICY],[],["Country","Guests","Percent of represented"],...report.countries.map(row=>[row.name,row.count,nationalityPercent(row.percentOfRepresented)]),["Unresolved country context",report.summary.unresolvedGuests,"—"]];
}
export function nationalityCopySummary(report:NationalityReport){
  return`Nationality Report · ${report.metadata.property.name} · ${report.metadata.operatingDate}\nCurrent in-house country context\n\n${nationalitySummaryRows(report).map(([key,value])=>`${key}: ${value}`).join("\n") }\n\n${report.countries.map(row=>`${row.name}: ${row.count} · ${nationalityPercent(row.percentOfRepresented)}`).join("\n") }\nUnresolved country context: ${report.summary.unresolvedGuests}\n\nCloudbeds country context: ${report.metadata.sourceStatus} · Population ${report.metadata.populationCompleteness}${report.metadata.limitation?`\n${report.metadata.limitation}`:""}\n${NATIONALITY_REPORT_POLICY}`;
}
// Explicit export projection keeps operational records and guest details out.
export function nationalityJsonExport(report:NationalityReport,generatedBy:string,generatedAt=new Date().toISOString()){
  const m=report.metadata,s=report.summary;
  return{
    metadata:{reportType:m.reportType,property:{id:m.property.id,name:m.property.name},operatingDate:m.operatingDate,generatedAt,generatedBy,sourceStatus:m.sourceStatus,sourceTimestamp:m.sourceTimestamp,sourceConfirmedAt:m.sourceConfirmedAt,sourceRevision:m.sourceRevision,populationCompleteness:m.populationCompleteness,enumeratedGuests:m.enumeratedGuests,limitation:m.limitation},
    summary:{totalGuests:s.totalGuests,representedGuests:s.representedGuests,unresolvedGuests:s.unresolvedGuests,coveragePct:s.coveragePct,uniqueCountries:s.uniqueCountries},
    countries:report.countries.map(row=>({code:row.code,name:row.name,count:row.count,percentOfRepresented:row.percentOfRepresented})),
    policy:NATIONALITY_REPORT_POLICY,
  };
}
