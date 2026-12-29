import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {apapachoAssets,apapachoProblemLibrary} from '@/config/properties/apapacho-intake';
import {attendanceSummary} from '@/domain/attendance-period';
import {canReadBedInspections,inspectionProperty} from '@/domain/bed-inspection-report';
import {caseReportDay,guestCasesReport} from '@/domain/guest-case-report';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import type {LearningContext,LearningItem,LearningParts,LearningRange} from '@/domain/learning-report';
import {canReadMaintenanceLog,isClosed,reportDay,selectRepairs} from '@/domain/maintenance-log';
import {operatingDateFor} from '@/domain/operating-day';
import {reportingDates,shiftServiceDate} from '@/domain/reporting-period';
import {serviceCases} from '@/domain/scorecard-service';
import {canReadAttendance} from '@/domain/time-clock';
import type {MaintenanceTicket} from '@/domain/tools';
import {inspectionStart} from '@/domain/turnover-inspection-deadline';
import type {GuestCase} from '@/domain/types';
import {readInspectionDecisions} from './binding-store';
import {readSharedDocumentFields} from './house-store';
import {report as attendance} from './time-clock';

type Sections=Pick<LearningParts,'recurring'|'operational'|'standards'>;
type Result=Partial<Sections>;
const within=(day:string,r:LearningRange)=>day>=r.from&&day<=r.to;
const dates=(r:LearningRange)=>reportingDates(r.from,r.to,31);
const reports='/tools/reports';
const unavailable='Unavailable';
const count=(n:number,noun:string)=>n+' '+noun+(n===1?'':'s');
const counts=(days:string[])=>{
  const totals=new Map<string,number>();
  for(const day of days)totals.set(day,(totals.get(day)??0)+1);
  return [...totals].sort(([a],[b])=>a.localeCompare(b)).map(([day,n])=>day+' · '+n);
};

async function complaints({current,previous}:LearningContext):Promise<Result>{
  const source=await readSharedDocumentFields('house',['guestCases']);
  const rows=(source?.state as {guestCases?:GuestCase[]})?.guestCases;
  if(source?.scope!=='house'||!Array.isArray(rows))throw Error();
  // Match the scorecard's two complaint categories. A reopening or a closure
  // inside the range must never bring an old complaint into the opening count.
  const cases=rows.filter(c=>c.category==='Complaint'||c.category==='Guest complaint');
  function read(range:LearningRange){
    const summary=guestCasesReport(cases,{startDate:range.from,endDate:range.to,status:'ALL'},inspectionProperty);
    const opened=summary.rows.filter(r=>r.openedAt&&within(caseReportDay(r.openedAt),range));
    const service=serviceCases(cases,dates(range));
    const due=service?.followUp;
    return {
      opened,undated:summary.unplaced+summary.rows.filter(r=>!r.openedAt).length,
      stillOpen:opened.filter(c=>c.status!=='RESOLVED').length,
      reopened:service?.reopened,
      followUp:due?due.total?(due.total-due.met)+' of '+due.total+' missed':'None due':unavailable,
      missed:due?due.total-due.met:0,
    };
  }
  const now=read(current),prior=read(previous);
  const links=[{label:'Guest Care',href:reports+'?report=GUEST_CARE&caseFrom='+current.from+'&caseTo='+current.to+'&caseStatus=ALL'}];
  const value=(r:typeof now)=>r.opened.length+' opened'+(r.undated?' · partial':'');
  // Show matching issue categories separately rather than treating every
  // Guest Care case as a complaint or classifying private notes.
  const issues=['Noise','Cleanliness','Bathroom','Room / bed','Payment','Wi-Fi','Activity / event','Staff interaction','Service recovery'];
  const service=guestCasesReport(rows.filter(r=>issues.includes(r.category)),{
    startDate:previous.from,endDate:current.to,status:'ALL'
  },inspectionProperty);
  const related=issues.flatMap(category=>{
    const days=service.rows.filter(r=>r.category===category&&r.openedAt).map(r=>caseReportDay(r.openedAt!));
    const selected=days.filter(day=>within(day,current));
    const before=days.filter(day=>within(day,previous));
    if(!selected.length||selected.length+before.length<2)return [];
    return [{title:'Guest issues · '+category,value:count(selected.length,'case'),prior:count(before.length,'case'),links,
      detail:'Dated cases in the same category.',action:'Check whether the same cause is recurring.',
      evidence:counts(selected),tone:'review' as const}];
  });
  return {
    recurring:[{title:'Guest complaints',value:value(now),prior:value(prior),links,
      detail:now.stillOpen+' still open · '+(now.reopened===undefined?'Reopenings unconfirmed':now.reopened+' reopened')+
        (now.undated?' · '+now.undated+' missing dates':''),
      evidence:['By date opened in Mexico City. No-shows and room moves are excluded.',...counts(now.opened.map(c=>caseReportDay(c.openedAt!)))],
      ...(now.opened.length>1||now.reopened?{tone:'review',action:'Compare the cases for a common cause before changing the procedure.'}:{})},...related],
    operational:[{title:'Complaint follow-up deadlines',value:now.followUp,prior:prior.followUp,links,
      detail:'Each promised update counts on its original due date.',
      ...(now.missed?{tone:'review',action:'Check who took over the follow-up at shift change.'}:{})}],
  };
}

async function maintenance({current,previous}:LearningContext):Promise<Result>{
  const source=await readSharedDocumentFields('tools',['maintenanceTickets']);
  const tickets=(source?.state as {maintenanceTickets?:MaintenanceTicket[]})?.maintenanceTickets;
  if(source?.scope!=='tools'||!Array.isArray(tickets)||tickets.some(t=>!t.id)||new Set(tickets.map(t=>t.id)).size!==tickets.length)throw Error();
  const select=(r:LearningRange)=>selectRepairs(tickets,{...r,status:'ALL',route:'ALL'});
  const now=select(current),prior=select(previous);
  const undated=tickets.filter(t=>!reportDay(t.reportedAt)).length;
  const links=[{label:'Maintenance log',href:reports+'?report=MAINTENANCE_LOG&maintenanceFrom='+current.from+'&maintenanceTo='+current.to}];
  // Only surface known asset / category labels. Titles, locations and notes
  // may include names. Never assume all "Other" repairs are one problem.
  const standards:LearningItem[]=[];
  const repeated:string[]=[];
  for(const problem of apapachoProblemLibrary){
    const matches=now.filter(({ticket})=>ticket.problemClass===problem.name);
    if(matches.length<problem.repeatThreshold)continue;
    repeated.push(problem.name+' × '+matches.length);
    standards.push({title:problem.name,value:matches.length+' tickets',tone:'review',links,
      prior:count(prior.filter(({ticket})=>ticket.problemClass===problem.name).length,'ticket'),
      action:'Check the repair procedure with '+problem.defaultOwner+'.',detail:problem.standardResponse.join(' · '),
      evidence:counts(matches.map(m=>m.day))});
  }
  const assets=apapachoAssets.flatMap(asset=>{
    const total=now.filter(({ticket})=>ticket.assetId===asset.id).length;
    return total>1?[asset.name+' × '+total]:[];
  });
  const detail=[now.filter(r=>!isClosed(r.ticket)).length+' still open',...repeated,...assets,
    ...(undated?[count(undated,'undated ticket')+' excluded']:[])].join(' · ');
  const value=(n:number)=>n+' reported'+(undated?' · partial':'');
  return {standards,recurring:[{title:'Maintenance',value:value(now.length),prior:value(prior.length),detail,links,
    evidence:['Reported by date. A ticket can match both an asset and a problem class.',...counts(now.map(t=>t.day))],
    ...(repeated.length||assets.length?{tone:'review',action:'Review repeat repairs before closing the next ticket.'}:{})}]};
}

async function arrivals({current,previous}:LearningContext):Promise<Result>{
  const log=await attendance({from:previous.from,to:current.to});
  function read(range:LearningRange){
    const rows=log.rows.filter(row=>within(row.day,range));
    const punched=rows.filter(r=>r.status==='Late'||r.status==='On time');
    if(punched.some(r=>r.late===undefined||!Number.isSafeInteger(r.late)||r.late<0))throw Error();
    const {lateCount,lateMinutes}=attendanceSummary(punched,'','','');
    const missing=rows.filter(r=>r.status==='Missing').length;
    const untracked=rows.filter(r=>r.status==='Not tracked').length;
    return {
      value:punched.length?lateCount+' of '+punched.length+' late · '+lateMinutes+' min':
        !rows.length?'No shifts':untracked===rows.length?'Not tracked':'No clock-ins',
      detail:rows.length?count(missing,'missing clock-in')+' · '+count(untracked,'shift')+' outside tracking':'No published shifts or punched shifts in range.',
      evidence:counts(punched.filter(r=>r.status==='Late').map(r=>r.day)),lateCount,missing
    };
  }
  const now=read(current);
  const links=[{label:'Weekly Attendance',href:reports+'?report=WEEKLY_ATTENDANCE&attendanceFrom='+current.from+'&attendanceTo='+current.to}];
  return {operational:[{title:'Staff arrivals',value:now.value,prior:read(previous).value,detail:now.detail,links,
    evidence:['Recorded arrivals by shift start date. Missing punches are excluded from lateness.',...now.evidence],
    ...(now.lateCount||now.missing?{tone:'review',action:'Review shift start times and missing punches separately.'}:{})}]};
}

async function rework({current,previous,now}:LearningContext):Promise<Result>{
  const from=inspectionStart(previous.from),until=inspectionStart(shiftServiceDate(current.to,1));
  const events=await readInspectionDecisions(new Date(from).toISOString(),new Date(until).toISOString());
  const failures=new Map<string,{date:string;failedAt:number;passedAt?:number}>();
  const recorded=new Set<string>();
  for(const event of events){
    const at=Date.parse(event.at);
    if(!event.workId||!event.unitId||!Number.isFinite(at)||at<from||at>=until||at>now.getTime())throw Error();
    const key=JSON.stringify([event.workId,event.unitId]);
    const date=operatingDateFor(new Date(at));
    if(!within(date,current)&&!within(date,previous))continue;
    recorded.add(date);
    const first=failures.get(key);
    if(event.kind==='TURNOVER_VERIFICATION_REJECTED'){
      if(!first)failures.set(key,{date,failedAt:at});
      else {first.failedAt=at;delete first.passedAt;}
    }else if(event.kind==='TURNOVER_VERIFIED_READY'){
      if(first&&at>first.failedAt)first.passedAt=at;
    }else throw Error();
  }
  const read=(range:LearningRange)=>{
    const rows=[...failures.values()].filter(r=>within(r.date,range));
    const days=dates(range).filter(day=>recorded.has(day));
    const partial=days.length<dates(range).length||inspectionStart(shiftServiceDate(range.to,1))>now.getTime();
    return {rows,days,value:days.length?rows.length+' rejected'+(partial?' · partial':''):'No records'};
  };
  const selected=read(current);
  const times=selected.rows.map(r=>r.date);
  const weeks=dates(current).filter((_,i)=>i%7===0);
  const links=weeks.map((from,i)=>{
    const to=weeks[i+1]?shiftServiceDate(weeks[i+1],-1):current.to;
    return {label:'Bed inspections · '+from+' – '+to,href:reports+'/bed-inspections?from='+from+'&to='+to};
  });
  const item:LearningItem={title:'Inspection rework',value:selected.value,prior:read(previous).value,links,
    detail:(selected.rows.length?selected.rows.filter(r=>r.passedAt).length+' later passed · ':'')+count(selected.days.length,'day')+' with inspection records',
    evidence:['First rejection per turnover across both periods, grouped by the 7 am operating day. Bed Inspections shows completed checks.',...counts(times)],
    ...(times.length?{tone:'review',action:'Check what required a second inspection.'}:{})};
  const repeatedDays=new Set(times).size;
  return {recurring:[item],standards:repeatedDays>1?[{title:'Turnover checklist',value:'Rework on '+repeatedDays+' days',
    links,evidence:counts(times),tone:'review',
    action:'Compare the issues across days and rehearse the missed checks with Housekeeping.'}]:[]};
}

const managerChecks=[
  ['walkthrough','Property walk'],['morningHuddle','Morning huddle'],['afternoonHuddle','Afternoon huddle'],
  ['housekeeping','Housekeeping readiness'],['handover','Manager handover'],
] as const;

async function deadlines({current,previous,scores,profile}:LearningContext):Promise<Result>{
  const closed=(await scores()).filter(s=>s.status==='CLOSED');
  const controls=['exceptions',...(canReadMaintenanceLog(profile)?['maintenance']:[])];
  const links=[{label:'House Scorecard',href:reports+'/house-scorecard?from='+current.from+'&to='+current.to}];
  function read(range:LearningRange){
    const days=dates(range),evidence:string[]=[],late:string[]=[],gaps:string[]=[];
    const repeated=new Map<string,number>();
    let inspected=0,misses=0,assessed=0;
    for(const date of days){
      const score=closed.find(s=>s.date===date);
      if(!score)continue;
      const check=(key:string)=>score.items.find(i=>i.area==='Operations'&&i.key===key);
      const inspection=check('inspections');
      // Earlier formulas measure occupancy, not the 14:00 release deadline.
      if(score.formula===4&&inspection&&(inspection.state==='NA'||inspection.units)){
        const n=inspection.units?.missed??0;
        inspected++;
        misses+=n;
        evidence.push(date+' · '+(inspection.state==='NA'?'None due':n+' missed'));
      }
      const confirmed=controls.every(key=>{
        const item=check(key);
        return item&&(item.state==='NA'||typeof item.credit==='number');
      });
      if(confirmed){
        assessed++;
        const overdue=controls.filter(key=>check(key)?.state==='MISSED');
        if(overdue.length)late.push(date+' · '+overdue.join(' and '));
      }
      for(const [key,name] of managerChecks){
        const item=check(key);
        if(item?.state==='MISSED'||item?.state==='PARTIAL'){
          gaps.push(date+' · '+name);
          repeated.set(name,(repeated.get(name)??0)+1);
        }
      }
    }
    const coverage=(n:number)=>n<days.length?' · '+n+'/'+days.length+' days':'';
    return {evidence,late,gaps,repeated,misses,
      inspected:inspected?misses+' missed'+coverage(inspected):'Unconfirmed',
      overdue:assessed?late.length+' of '+assessed+' confirmed'+(assessed<days.length?' · partial':''):'Unconfirmed'};
  }
  const now=read(current),prior=read(previous);
  const repeats=[...now.repeated].filter(([,n])=>n>=2);
  return {
    operational:[
      {title:'Inspection deadlines',value:now.inspected,prior:prior.inspected,links,
        detail:'Due by 2 pm or earlier use. Later releases are due by first use or close.',
        evidence:['Closed scores only, by the day due. Unconfirmed dates are excluded.',...now.evidence],
        ...(now.misses?{tone:'review',action:'Check release times and arrange inspection cover before the deadline.'}:{})},
      {title:'Overdue at day close',value:now.overdue,prior:prior.overdue,links,
        detail:canReadMaintenanceLog(profile)?'Days with overdue urgent repairs or high-priority exceptions.':'Days with overdue high-priority exceptions.',
        evidence:['Each confirmed day counts once, even with multiple overdue items.',...now.late],
        ...(now.late.length?{tone:'review',action:'Check what carried into the next shift.'}:{})}
    ],
    standards:repeats.length?[{title:'Repeated gaps in manager checks',value:repeats.map(([name,n])=>name+' · '+n+' days').join(' / '),
      tone:'review',action:'Review how the team completes and records these checks before handover.',
      evidence:['Missed or partially completed groups on closed scorecards.',...now.gaps],links}]:[],
  };
}

export async function readLearningOperations(ctx:LearningContext,role:string):Promise<Sections>{
  const {profile}=ctx;
  const sections:Sections={recurring:[],operational:[],standards:[]};
  if(!hasPropertyAccess(profile,inspectionProperty)||!hasPermission(profile,'TOOLS_REPORTS'))return sections;
  const jobs:Promise<Result>[]=[];
  function add(section:keyof Sections,title:string,read:(c:LearningContext)=>Promise<Result>){
    jobs.push(read(ctx).catch(()=>({[section]:[{title,value:unavailable,detail:'Could not confirm the saved records. Try refreshing.'}]})));
  }
  if(hasPermission(profile,'REPORT_GUEST_VIEW')&&hasPermission(profile,'GUEST_CASE_VIEW'))add('recurring','Guest complaints and follow-ups',complaints);
  if(canReadMaintenanceLog(profile))add('recurring','Maintenance',maintenance);
  if(canReadBedInspections(profile))add('recurring','Inspection rework',rework);
  if(canReadAttendance(role,profile))add('operational','Staff arrivals',arrivals);
  // Match closedScores. Its Operations items require both rights.
  if(canReadHouseScorecard(profile)&&hasPermission(profile,'HOUSE_MANAGER_DAILY')&&canReadBedInspections(profile)){
    add('operational','Inspection and operations deadlines',deadlines);
  }
  for(const result of await Promise.all(jobs)){
    for(const section of ['recurring','operational','standards'] as const)sections[section].push(...result[section]??[]);
  }
  return sections;
}
