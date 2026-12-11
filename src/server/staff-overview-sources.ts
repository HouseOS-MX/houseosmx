import {readSharedDocumentFields} from './house-store';
import {operatingDateFor} from '@/domain/operating-day';
import {unavailableAccommodation} from '@/domain/accommodation-performance';

const fields={
 house:['operatingDate','rooms','roomControls','guestCases','tasks','exceptions','eventPreflight'],
 tools:['calendarEvents','scheduleAssignments','people','scheduleStatus','maintenanceTickets','standards','schedulePublications','scheduleResponsibilityDefinitions','scheduleTemplateWeeks'],
} as const;

/** No payment/cash collections, event results, revenue strategies or audit payloads are read. */
export async function readStaffOverviewDocument(scope:keyof typeof fields,conditionOnly=false){
 // The score needs the stayover standards and maintenance holds, never a full roster.
 const document=conditionOnly&&scope==='tools'
  ?await readSharedDocumentFields('tools',['maintenanceTickets','standards'])
  :await readSharedDocumentFields(scope,fields[scope],{overviewProjection:true});
 // Never invoke a write barrier with a partial document, or call yesterday current.
 if(scope==='house'&&document&&(document.state as {operatingDate?:string})?.operatingDate!==operatingDateFor())throw Error('Current House operating date is not confirmed.');
 return document;
}

/** Same occupancy and quality facts, without fetching revenue, rates or financial issue text. */
export async function readStaffCategoryOccupancy(date:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid occupancy date.');
 const keys=['schemaVersion','data.schemaVersion','data.propertyId','data.startDate','data.endDate','data.currency','data.reportId','data.freshness','data.asOf','data.serviceState','data.completeness','data.dorm.occupancyPct','data.private.occupancyPct','data.coverage.days','data.coverage.revenueComplete','data.coverage.dormComplete','data.coverage.privateComplete','data.issues.0.code'] as const;
 const document=await readSharedDocumentFields(`canonical:8335835769864192:accommodation-report-v2-${date}-${date}`,keys),r=document?.state as Record<string,unknown>|undefined;
 if(!r||r.schemaVersion!==1||r['data.schemaVersion']!==2)return null;
 const model=unavailableAccommodation({propertyId:String(r['data.propertyId']),startDate:String(r['data.startDate']),endDate:String(r['data.endDate']),currency:String(r['data.currency'])},r['data.serviceState'] as 'OPEN','');
 model.schemaVersion=2;model.reportId=r['data.reportId'] as 110;model.freshness=r['data.freshness'] as typeof model.freshness;model.asOf=r['data.asOf'] as string|null;model.completeness=r['data.completeness'] as typeof model.completeness;
 model.dorm.occupancyPct=r['data.dorm.occupancyPct'] as number|null;model.private.occupancyPct=r['data.private.occupancyPct'] as number|null;
 model.coverage={days:r['data.coverage.days'] as number,revenueComplete:r['data.coverage.revenueComplete']===true,dormComplete:r['data.coverage.dormComplete']===true,privateComplete:r['data.coverage.privateComplete']===true};
 model.issues=typeof r['data.issues.0.code']==='string'?[{code:r['data.issues.0.code'],category:null,message:''}]:[];
 return model;
}
