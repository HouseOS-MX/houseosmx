import type {HouseDayScore,HouseScoreItem} from '@/domain/house-day-score';

const manager=(what:string,time:string)=>
  what+' From '+time+', credit follows the share of items checked on the manager’s daily list. Later updates count until the day closes.';

// Only look up the item the server has already authorized. Explanations use
// the same reading as the ring, without a second request or any guest data.
const rules:Record<string,string>={
  occupancy:'The share of available capacity occupied for this operating day. At least 90% earns full credit, 80% to under 90% earns half, and below 80% earns none.',
  sales:'Bar sales so far compared with expected sales by this time. Meeting the pace earns full credit. At close, the full daily target decides the result.',
  opening:'The Bar team records the group announcement by 17:30, including that minute. A missing reminder costs 1 point and a late one costs 0.5. At 07:00 it counts once among the 15 opening checks, replacing the live deduction.',
  closing:'The Bar team records each closing task before the operating day ends at 07:00. At close, credit equals the share of the 11 tasks recorded.',
  dob:'DOB means date of birth. This measures how many guest profiles from that day’s checked-in bookings have a date of birth on file. The percentage of complete profiles determines credit.',
  followUp:'A promised follow-up on a guest complaint counts when its deadline arrives. Credit is the share completed by the original promised time.',
  birthday:'A birthday during a booked stay appears here even without a plan. Only eligible saved plans count. Honoring a request for no attention earns full credit. Late discoveries are excluded. Open plans without an outcome lose credit at 07:00.',
  preflight:'The team must confirm the details, brief, owner, readiness and guest impact before each event or activity starts. A complete, unblocked preflight earns full credit. Completion at or after the start earns zero. Birthdays are tracked separately.',
  execution:'After an event ends, credit is the share of required event tasks marked done. Invitations, promotions, check-ins and announcements are excluded. An unfinished event can still have a completed preflight.',
  walkthrough:manager('The property walk checks cleanliness, presentation and issues that need an owner.','10:30'),
  morningHuddle:manager('The morning briefing covers departures, cleaning assignments, guest needs and shift priorities.','10:40'),
  afternoonHuddle:manager('The afternoon briefing covers arrivals, room readiness, guest issues and evening plans.','16:10'),
  housekeeping:manager('The manager checks cleaning progress, verifies ready rooms and beds, and reports delays to Reception.','18:00'),
  handover:manager('The manager records unresolved issues, their owners, deadlines and next steps for the incoming shift.','18:00'),
  inspections:'The first number counts turnovers with a verified inspection by the time the bed was first occupied. The second counts all occupied turnovers. A later inspection cannot recover that turnover’s points.',
  maintenance:'Urgent or critical repairs stay open until verified or closed. One overdue repair removes credit for this check until it is resolved. Work still within its deadline carries no deduction.',
  exceptions:'High or critical issues count while unresolved, including those being mitigated. Any overdue issue removes credit until resolved. Issues already counted as active urgent repairs are excluded.',
  restricted:'This total combines deductions outside your access. They are already included in the House score. A manager with access can review the individual checks.'
};

const number=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const points=(n:number)=>n<.01?'less than 0.01 points':number.format(n)+(number.format(n)==='1'?' point':' points');

const fixedRules:Record<string,string>={
  occupancy:'House occupancy of 90% or more costs nothing. From 80% to below 90% the House loses 1.79 points. Below 80% it loses 3.57.',
  sales:'No points are lost before 20:00 Mexico City time. From 20:00 until midnight, the loss follows the percentage shortfall against expected sales so far, up to 6.67 points. Both figures start at 07:00. After midnight, sales count toward the previous night. At the 07:00 close, the full night’s result replaces live pace. Missing the daily target costs 6.67 points once.',
  opening:'Record the group announcement by 17:30, including that minute. A missing reminder costs 1 point and a late one costs 0.5. At close it counts once, alongside 14 other opening checks worth about 0.167 points each.',
  closing:'Record the 11 closing tasks by 07:00. Each missed task costs about 0.303 points, up to 3.33 for the day.',
  dob:'DOB means date of birth. Multiply the percentage of checked-in arrival profiles missing a DOB by 3.75 points to find the loss.',
  followUp:'Each guest complaint follow-up missed by the original promised time costs 1.25 points, up to 3.75 for the day.',
  birthday:'A booking alone costs nothing. When a birthday is known and the guest is already in house, record the plan or preference by 18:00 the day before. A confirmed miss costs 2.50 points once per birthday, even if both preflight and care were missed. The combined daily limit is 3.75 points. Respecting a request for no attention earns full credit.',
  preflight:'Confirm the details, brief, owner, readiness and guest impact and clear any holds before the start. The day’s events and activities split 2.50 points equally. Only programs that have started count.',
  execution:'When an event ends, each unfinished required task costs 0.25 points, up to 2.50 for the day. Invitations, promotions, check-ins and announcements are excluded.',
  walkthrough:rules.walkthrough+' Each missed item costs 0.125 points, up to 1 point.',
  morningHuddle:rules.morningHuddle+' Each missed item costs 0.10 points, up to 0.70.',
  afternoonHuddle:rules.afternoonHuddle+' Each missed item costs 0.10 points, up to 1 point.',
  housekeeping:rules.housekeeping+' Each missed item costs 0.25 points, up to 1.50.',
  handover:rules.handover+' Each missed item costs 0.10 points, up to 0.80.',
  inspections:'Each bed or private room must pass inspection before first occupancy. Each miss costs 0.50 points, up to 10 points per day. A later pass cannot recover those points.',
  maintenance:'Each overdue repair still open costs 1.25 points if urgent or 2.50 if critical. The daily limit is 2.50. Resolving the repair clears its live deduction.',
  exceptions:'Each overdue issue still open costs 1.25 points if high priority or 2.50 if critical, up to 2.50 per day. Linked repairs count only once.'
};

const serviceRules:Record<string,string>={
  ...fixedRules,
  occupancy:'Each percentage point below 90% costs one House point. At 80% occupancy the loss is 10 points. At or above 90% there is no deduction or bonus.',
  inspections:'Beds and private rooms released for turnover must pass by 14:00 Mexico City time or before earlier use, even if unsold. For a later release, the deadline is first use or the 07:00 close, whichever comes first. Each miss costs 0.50 once on the day due, up to 10 points per day. A late pass does not erase the miss.'
};

export function explainCheck(item:HouseScoreItem,formula?:HouseDayScore['formula']){
  const {key,credit,lost}=item;
  if(key==='restricted')return rules.restricted;
  const active=formula===4?serviceRules:formula===3?fixedRules:rules;
  const rule=key==='maintenance'&&formula===4&&item.label==='Overdue repairs'?
    'Normal repairs cost 0.50 points each after 72 hours from the original report. Overdue urgent repairs cost 1.25 and critical repairs cost 2.50. The daily limit is 2.50 points. Verification or closure clears the loss at the next live update.':
    Object.hasOwn(active,key)?active[key]:'This check uses the recorded result for the operating day.';
  if(credit==='UNCONFIRMED')return rule+' The evidence is incomplete, so no points are deducted.';
  if(credit==='PENDING')return rule+' This check is still open. No points are deducted yet.';
  if(credit==='NA')return rule+' This item is excluded from scoring.';
  if(credit===1)return rule+' This check earned full credit.';
  if(lost<=0||!Number.isFinite(credit))return rule;
  if(formula===3||formula===4){
    const missed=item.units?.missed;
    if(key==='inspections'&&missed)return rule+' '+missed+(missed>20?' missed. The daily limit keeps the loss at ':' missed × 0.50 = ')+points(lost)+'.';
    return rule+' The House lost '+points(lost)+' here.';
  }
  const missed=1-credit;
  if(missed===1)return rule+' This check lost its full value of '+points(lost)+'.';
  return rule+' The House lost '+number.format(100*missed)+'% of the '+points(lost/missed)+' available for this check.';
}
