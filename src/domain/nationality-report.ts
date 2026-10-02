export const NATIONALITY_REPORT_POLICY="Nationality uses explicit Cloudbeds nationality/citizenship evidence only. Residence/address country is separate and never fills a missing nationality.";
export type NationalityReport={
  metadata:{
    reportType:"NATIONALITY";
    property:{id:string;name:string};
    operatingDate:string;
    generatedAt:string;
    sourceTimestamp:string;
    sourceStatus:"LIVE"|"PARTIAL";
    populationCompleteness:"COMPLETE"|"PARTIAL";
    limitation:string|null;
  };
  summary:{totalGuests:number;knownNationality:number;unresolvedNationality:number;coveragePct:number|null;uniqueNationalities:number};
  nationalities:Array<{code:string|null;name:string;count:number;percentOfKnown:number}>;
};
export const nationalityPercent=(value:number|null)=>value===null?"N/A":`${value.toFixed(1)}%`;
export function nationalitySummaryRows(report:NationalityReport):Array<[string,string|number]>{
  const s=report.summary;
  return[["Guests in house",s.totalGuests],["Nationality known",s.knownNationality],["Unresolved",s.unresolvedNationality],["Coverage",nationalityPercent(s.coveragePct)],["Nationalities represented",s.uniqueNationalities]];
}
export function nationalityCsvRows(report:NationalityReport):Array<Array<string|number>>{
  return[["Metric","Value"],...nationalitySummaryRows(report),["Operating date",report.metadata.operatingDate],["Source status",report.metadata.sourceStatus],["Population completeness",report.metadata.populationCompleteness],[],["Nationality","Guests","Percent of known"],...report.nationalities.map(row=>[row.name,row.count,nationalityPercent(row.percentOfKnown)]),["Unresolved nationality",report.summary.unresolvedNationality,"—"]];
}
export function nationalityCopySummary(report:NationalityReport){
  return`Nationality Report · ${report.metadata.property.name} · ${report.metadata.operatingDate}\n\n${nationalitySummaryRows(report).map(([key,value])=>`${key}: ${value}`).join("\n") }\n\n${report.nationalities.map(row=>`${row.name}: ${row.count} · ${nationalityPercent(row.percentOfKnown)}`).join("\n") }\nUnresolved nationality: ${report.summary.unresolvedNationality}\n\nCloudbeds nationality: ${report.metadata.sourceStatus} · Population ${report.metadata.populationCompleteness}${report.metadata.limitation?`\n${report.metadata.limitation}`:""}\n${NATIONALITY_REPORT_POLICY}`;
}
// Explicit export projection keeps operational records and guest details out.
export function nationalityJsonExport(report:NationalityReport,generatedBy:string,generatedAt=new Date().toISOString()){
  const m=report.metadata,s=report.summary;
  return{
    metadata:{reportType:m.reportType,property:{id:m.property.id,name:m.property.name},operatingDate:m.operatingDate,generatedAt,generatedBy,sourceStatus:m.sourceStatus,sourceTimestamp:m.sourceTimestamp,populationCompleteness:m.populationCompleteness,limitation:m.limitation},
    summary:{totalGuests:s.totalGuests,knownNationality:s.knownNationality,unresolvedNationality:s.unresolvedNationality,coveragePct:s.coveragePct,uniqueNationalities:s.uniqueNationalities},
    nationalities:report.nationalities.map(row=>({code:row.code,name:row.name,count:row.count,percentOfKnown:row.percentOfKnown})),
  };
}
