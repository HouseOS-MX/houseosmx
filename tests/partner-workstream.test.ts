import {expect,it} from 'vitest';
import {actionForTeam,openingBlockers} from '@/domain/event-board';
import {executionPlanError} from '@/domain/event-execution-plan';
import {partnerTeamChoices} from '@/domain/event-partner-timeline';
import type {CalendarEvent,EventPlan} from '@/domain/tools';

it.each(['DJs','External cleaning staff','External bartenders'])('links a %s task without creating an invalid department or a second action',workstream=>{
 const task={id:'one',department:'Activities',owner:'Event Lead',workstream,status:'OPEN',phase:'BEFORE',stage:'flight',task:'Confirm arrival',supportingDepartments:['Security']} as const;
 const plan={eventId:'night',departmentWork:[{...task,supportingDepartments:['Security']}]} as EventPlan;
 const action=plan.departmentWork![0];
 expect(executionPlanError(plan)).toBeNull();
 for(const team of [workstream,'Event Lead','Security'])expect(actionForTeam(action,team)).toBe(true);
 expect(actionForTeam(action,'Front Desk')).toBe(false);
 expect(partnerTeamChoices(plan).find(row=>row.team===workstream)?.ids).toEqual(['one']);
 expect(openingBlockers({date:'2026-12-31'} as CalendarEvent,plan)).toHaveLength(1);
 action.status='DONE';
 expect(openingBlockers({date:'2026-12-31'} as CalendarEvent,plan)).toHaveLength(0);
});
