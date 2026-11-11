'use client';
import {useAccessSession} from './AccessGate';
import {HouseCoverage} from './HouseCoverage';
import {FrontDeskPendingBalances} from './FrontDeskPendingBalances';
import {LoadingCard,SourceFeedback} from './LoadingFeedback';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useOverviewSource,OVERVIEW_OPERATIONAL_REFRESH_MS} from '@/lib/use-overview-source';
import {coverageClock,coverageSchedule} from '@/domain/house-coverage';
import {scheduleActiveAt} from '@/domain/schedule-roster';
import type {StaffOverview} from '@/domain/staff-overview';
import type {ToolsState} from '@/domain/tools';
import styles from './FrontDeskToday.module.css';

type CoverageRead=Pick<StaffOverview,'ok'|'propertyId'|'operatingDate'|'coverage'>;
export function FrontDeskOperationalCoverage({operatingDate,tools,loading=false}:{operatingDate:string;tools:Partial<ToolsState>;loading?:boolean}){
 const {profile,user,verification}=useAccessSession();
 const authorized=verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192');
 const staff=authorized&&hasPermission(profile,'STAFF_OVERVIEW_VIEW');
 const source=useOverviewSource<CoverageRead>({key:`front-desk-coverage:${operatingDate}`,url:'/api/operations/staff-overview?section=coverage',enabled:staff,accessScope:clientSecurityIdentity(user,profile),refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS});
 // Never turn an unavailable/mismatched date or a private own-roster into property-wide absence.
 const saved=staff&&source.value?.propertyId==='8335835769864192'&&source.value.operatingDate===operatingDate?source.value:null;
 const propertySchedule=authorized&&['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'].some(p=>hasPermission(profile,p as 'TOOLS'));
 const legacy=!staff&&!loading&&authorized?coverageSchedule(tools,operatingDate):null;
 const data=staff?saved?.coverage.data:legacy;
 const complete=staff?Boolean(saved?.coverage.data):Boolean(legacy&&propertySchedule);
 const rows=(data?.shifts??[]).filter(a=>a.function==='Front Desk');
 const clock=coverageClock(),current=clock.date===operatingDate;
 const isActive=(a:typeof rows[number])=>Boolean(current&&a.date&&scheduleActiveAt({...a,date:a.date},operatingDate,clock.minute));
 const active=rows.filter(isActive),leads=rows.filter(a=>/(lead|manager|supervisor|head)/i.test(a.position));
 const lead=leads.find(isActive)||active[0]||leads[0]||rows[0]||null;
 const next=current?rows.find(a=>{const [h,m]=a.start.split(':').map(Number);return h*60+m>clock.minute}):null;
 const pending=staff?source.latestAttempt===null&&!saved:loading;
 const absent=complete?'Not assigned':pending?'Loading coverage':'Coverage unavailable';
 if(!authorized)return null;
 return <>
  <section className="card fd-coverage311"><div className="cardhead"><h3>Front Desk coverage</h3><div className={styles.coverageMeta}><span>{rows.length?`${rows.length} published assignment${rows.length===1?'':'s'} today`:complete?'NO PUBLISHED FRONT DESK COVERAGE':pending?'LOADING PUBLISHED COVERAGE':'FULL COVERAGE UNAVAILABLE'}</span><FrontDeskPendingBalances operatingDate={operatingDate}/></div></div>
   {staff&&<SourceFeedback source={source} label="Published coverage"/>}
   {staff&&source.value&&!saved&&<p className="policy">Published coverage for {operatingDate} is unavailable. The returned operating date does not match.</p>}
   {!staff&&!propertySchedule&&<p className="policy">Your authorized roster only; full Front Desk coverage is not established.</p>}
   <div className="fd-coverage-grid311"><div className="fd-coverage-cell311 lead"><span>Responsible for Front Desk</span><b>{lead?.person??absent}</b><small>{lead?`${lead.position} · ${lead.start}–${lead.end}${isActive(lead)?' · on shift now':''}`:complete?'No published Front Desk assignment for today':'No property-wide assignment conclusion is available'}</small></div>
   <div className="fd-coverage-cell311"><span>Team on shift now</span><b>{active.length?active.map(a=>a.person).join(' · '):complete&&current?'No one scheduled now':'Current coverage not established'}</b><small>{active.length?active.map(a=>`${a.person} ${a.start}–${a.end}`).join(' · '):complete&&current?'No active Front Desk shift at this time':'Confirm the current dated roster'}</small></div>
   <div className="fd-coverage-cell311"><span>Next coverage</span><b>{next?.person??'—'}</b><small>{next?`${next.position} · ${next.start}–${next.end}`:complete&&current?'No later Front Desk assignment published today':'Later coverage not established'}</small></div></div>
  </section>
  {staff?(saved?.coverage.data?<HouseCoverage operatingDate={operatingDate} assignments={[]} scheduleStatus={tools.scheduleStatus??'DRAFT'} projection={saved.coverage.data} surface="staff"><p className="policy">{source.latestAttempt==='FAILED'?'LAST CONFIRMED':'CURRENT'} · Published canonical Schedule · confirmed {saved.coverage.asOf}</p></HouseCoverage>:pending?<LoadingCard label="House coverage"/>:<section className="card"><p className="policy">House coverage unavailable. No empty roster is assumed.</p></section>):loading?<LoadingCard label="House coverage"/>:<HouseCoverage definitionState={tools} operatingDate={operatingDate} assignments={tools.scheduleAssignments??[]} scheduleStatus={tools.scheduleStatus??'DRAFT'}/>}
 </>;
}
