import type {MaintenanceTicket} from './tools';

export function isActiveUrgentRepair(ticket:Pick<MaintenanceTicket,'status'|'severity'|'ownerClosure'>){
  return !ticket.ownerClosure&&ticket.status!=='CLOSED'&&ticket.status!=='VERIFIED'&&
    (ticket.severity==='URGENT'||ticket.severity==='CRITICAL');
}

const monthFormat=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit'});
const monthName=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'long'});

export function closedMaintenanceMonths(tickets:MaintenanceTicket[]) {
  const months=new Map<string,{key:string;label:string;year:string;tickets:MaintenanceTicket[]}>();
  for(const ticket of tickets){
    if(ticket.status!=='CLOSED'&&!ticket.ownerClosure)continue;
    const time=Date.parse(ticket.closedAt??ticket.ownerClosure?.at??'');
    let key='',label='Month unknown',year='';
    if(Number.isFinite(time)){
      const [month,localYear]=monthFormat.format(time).split('/');
      year=localYear;
      key=year+'-'+month;
      label=monthName.format(time);
    }
    const group=months.get(key)??{key,label,year,tickets:[]};
    group.tickets.push(ticket);
    months.set(key,group);
  }
  return [...months.values()].sort((a,b)=>b.key.localeCompare(a.key));
}
