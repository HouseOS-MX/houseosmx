import type {StaffOverview,StaffSection,StaffCoverage} from '@/domain/staff-overview';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import {overviewOperatingMetrics} from '@/domain/overview-operating-metrics';

/** Frozen synthetic server projection for Overview presentation tests, never Production data. */
export function overviewOperationalFixture(options:{date?:string;asOf?:string;pms?:CloudbedsTodaySnapshot;retained?:boolean;assignments?:Array<Record<string,string>>;countries?:StaffOverview['countries']['data']}={}):StaffOverview{
 const date=options.date||'2026-10-21',asOf=options.asOf||`${date}T18:00:00Z`,current=!options.retained;
 const section=<T>(data:T|null):StaffSection<T>=>({state:data==null?'UNAVAILABLE':current?'CURRENT':'LAST_CONFIRMED',data,asOf,source:'Synthetic canonical operational snapshot'});
 const pms=options.pms;
 const picture=pms?{date,occupancyPct:pms.counts.occupancyPct,occupiedUnits:pms.counts.bookedUnits,guests:pms.activity?.inHouseGuests??null,arrivals:pms.activity?.arrivalGuests??null,departures:pms.activity?.departureGuests??null,metrics:overviewOperatingMetrics(pms,current,'TODAY')}:null;
 const coverage:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',shifts:(options.assignments||[]).filter(row=>row.status==='PUBLISHED'&&row.date===date).map(row=>({id:row.id,personId:row.personId||null,person:row.person,function:row.function,position:row.position,date:row.date,start:row.start,end:row.end,active:row.start<='12:00'&&row.end>'12:00'}))};
 const evidence={state:'CURRENT' as const,asOf,detail:'Synthetic confirmed evidence'};
 return {ok:true,propertyId:'8335835769864192',operatingDate:date,operatingDateConfirmed:true,asOf,weatherAllowed:true,
  condition:section({condition:'ATTENTION_REQUIRED',dataHealth:current?'COMPLETE':'LAST_CONFIRMED',reason:'Synthetic governed operating evidence.'}),
  context:section({turnovers:0,awaitingVerification:0,birthdays:0,turnoverEvidence:evidence,verificationEvidence:evidence,birthdayEvidence:evidence}),
  programming:section([]),coverage:section(coverage),countries:section(options.countries??null),map:section([]),rooftop:section([]),
  today:section(picture),yesterday:section<NonNullable<StaffOverview['yesterday']['data']>>(null),experience:section<NonNullable<StaffOverview['experience']['data']>>(null),priorities:section<NonNullable<StaffOverview['priorities']['data']>>(null)};
}
