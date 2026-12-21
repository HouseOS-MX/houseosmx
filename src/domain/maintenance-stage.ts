import type {MaintenanceTicket} from './tools';

// Preserve the saved workflow events, including historical diagnosis and separate verification.
export function maintenanceStage(ticket:Pick<MaintenanceTicket,'status'|'assignedPersonId'|'ownerClosure'>){
  if(ticket.status==='CLOSED')return 'Verified and closed';
  if(ticket.ownerClosure)return 'Closed without verification';
  if(ticket.status==='SUBMITTED'||ticket.status==='VERIFIED')return 'Completed';
  return ticket.assignedPersonId?'Assigned':'Open';
}
