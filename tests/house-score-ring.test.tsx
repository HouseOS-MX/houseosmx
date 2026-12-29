import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {renderToStaticMarkup} from 'react-dom/server';
import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {HouseControlInstrument} from '@/components/HouseControlInstrument';
import {HouseScoreDetails} from '@/components/HouseScoreDetails';
import {houseDayScore} from '@/domain/house-day-score';
import {establishClientSecurity,clearClientSecurity,clientSecurityIdentity} from '@/lib/client-security-context';

const owner={id:'synthetic',role:'Owner'};
const identity=clientSecurityIdentity(owner,null);
const controls={pmsStatus:'LIVE' as const,exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:0,atRisk:0,inspectionDue:0},blockedBeds:0};
const asOf='2026-12-29T12:59:58Z';
const score=houseDayScore('2026-12-28',asOf,'LIVE',[
 {key:'preflight',area:'Activities',label:'Karaoke',detail:'2 of 5 checks verified',credit:0},
 {key:'turnover',area:'Operations',label:'Inspection',detail:'All passed',credit:1},
 {key:'closing',area:'Bar',label:'Closing',detail:'Due later',credit:'PENDING'},
 {key:'check',area:'Operations',label:'Housekeeping',detail:'Awaiting confirmation',credit:'UNCONFIRMED'}
]);
const api=vi.fn();
const showModal=vi.fn();
let view:ReactTestRenderer|undefined;
const ring=(scope?:string)=><HouseControlInstrument {...controls} scoreIdentity={scope} tone="CLEAR" signalCount={0}/>;
const mount=async(scope?:string)=>act(async()=>{
 view=create(ring(scope),{createNodeMock:node=>node.type==='dialog'?{showModal}:null});
});
const opener=()=>view!.root.findByProps({'aria-haspopup':'dialog'});
const mocked=(s:unknown)=>({ok:true,json:async()=>({ok:true,score:s})});

beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(asOf));
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('document',{hidden:false,addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',api.mockReset().mockResolvedValue(mocked(score)));
 establishClientSecurity(owner,null);
});
afterEach(async()=>{
 if(view)await act(async()=>view!.unmount());
 view=undefined;clearClientSecurity();vi.unstubAllGlobals();vi.useRealTimers();
});

it('opens a dialog from the live daily score when the older control subset is perfect',async()=>{
 await mount(identity);
 expect(api).toHaveBeenCalledWith('/api/operations/house-score',expect.objectContaining({cache:'no-store'}));
 expect(opener().props['aria-label']).toBe('House score 67% · partial · View points lost');
 expect(view!.root.findAllByType('text')[0].children.join('')).toBe('67%');
 await act(async()=>opener().props.onClick());
 expect(showModal).toHaveBeenCalledOnce();
 expect(view!.root.findByType('dialog').props['aria-label']).toBe('House score details');
});

it('separates missed checks from pending, met and missing evidence',()=>{
 const html=renderToStaticMarkup(<HouseScoreDetails score={score} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html).toContain('Where we lost points');
 expect(html).not.toContain('Today’s preflights');
 expect(html).toContain('−33.33 pts');
 expect(html).toContain('2 of 5 checks verified');
 expect(html).toContain('Due later');
 expect(html).toContain('Awaiting confirmation');
 expect(html).toContain('All passed');
 expect(html).toContain('provisional');
 expect(html.match(/data-loss="true"/g)).toHaveLength(1);
});

it('groups visible preflights ahead of other losses and counts each deduction exactly once',()=>{
 const grouped=houseDayScore(score.date,asOf,'LIVE',[
  {key:'opening',area:'Bar',label:'Opening reminder',detail:'Not recorded',credit:0},
  {key:'preflight',area:'Activities',label:'Activity checks',detail:'One of two ready',credit:.5,preflightCount:2},
  {key:'birthday',area:'Front Desk',label:'Birthday care',detail:'Plan verified',credit:1,preflightCount:1}
 ]);
 const html=renderToStaticMarkup(<HouseScoreDetails score={grouped} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html).toContain('Points lost</small><b>12.11</b>');
 expect(html).toMatch(/Today’s preflights \(3\).*Activity checks.*−11.11 pts.*Birthday care.*Other points lost.*Opening reminder.*−1 pt<\/strong>/);
 expect(html.match(/Activity checks|Birthday care|Opening reminder/g)).toHaveLength(3);
 expect(html).not.toContain('Checks met');
});

it('does not claim there are no losses when only preflights cost points',()=>{
 const grouped=houseDayScore(score.date,asOf,'LIVE',[
  {key:'preflight',area:'Activities',label:'Activity checks',detail:'One of two ready',credit:.5,preflightCount:2}
 ]);
 const html=renderToStaticMarkup(<HouseScoreDetails score={grouped} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html).toMatch(/Today’s preflights \(2\).*−50 pts/);
 expect(html).not.toMatch(/No deductions|Other points lost|Where we lost points/);
});

it('keeps pending birthday care visible once without inferring any restricted preflights',()=>{
 const grouped=houseDayScore(score.date,asOf,'LIVE',[
  {key:'birthday',area:'Front Desk',label:'Birthday care',detail:'Due at close',credit:'PENDING',preflightCount:1},
  {key:'preflight',area:'Activities',label:'Activity checks',detail:'None due',credit:'NA',preflightCount:0},
  {key:'restricted',area:'Operations',label:'Other House checks',detail:'Restricted',credit:.95}
 ]);
 const html=renderToStaticMarkup(<HouseScoreDetails score={grouped} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html).toMatch(/Today’s preflights \(1\).*Birthday care.*Pending.*Other points lost.*Other House checks/);
 expect(html).not.toContain('Activity checks');
 expect(html).not.toContain('Pending or unconfirmed');
});

it.each([{date:'2026-12-27'},{status:'CLOSED'},{percent:100},{percent:101},{items:null},{asOf:'2026-12-29T11:00:00Z'}])('never falls back to 100 for invalid evidence %j',async patch=>{
 api.mockResolvedValue(mocked({...score,...patch}));
 await mount(identity);
 expect(opener().props['aria-label']).toContain('unavailable');
 expect(view!.root.findAllByType('text')[0].children.join('')).toBe('--');
});

it('drops yesterday immediately at the 07:00 CDMX boundary',async()=>{
 await mount(identity);
 expect(opener().props['aria-label']).toContain('67%');
 await act(async()=>{await vi.advanceTimersByTimeAsync(2000)});
 expect(opener().props['aria-label']).toContain('unavailable');
 expect(api).toHaveBeenCalledTimes(2);
});

it('does not request score details for the staff control subset or an unmatched identity',async()=>{
 await mount();
 expect(view!.root.findAllByType('button')).toHaveLength(0);
 await act(async()=>view!.update(ring('wrong')));
 expect(api).not.toHaveBeenCalled();
 expect(opener().props['aria-label']).toContain('unavailable');
});

it('removes readings on authorization loss even if the previous account had a complete score',async()=>{
 await mount(identity);
 expect(opener().props['aria-label']).toContain('67%');
 clearClientSecurity();
 await act(async()=>view!.update(ring(identity)));
 expect(opener().props['aria-label']).toContain('unavailable');
});

it('explains each authorized value inside its own collapsed disclosure including met and exempt checks',()=>{
 const keys={
  Rooms:['occupancy'],Bar:['sales','opening','closing'],'Front Desk':['dob','followUp','birthday'],
  Activities:['preflight','execution'],
  Operations:['walkthrough','morningHuddle','afternoonHuddle','housekeeping','handover','inspections','maintenance','exceptions']
 };
 const inputs=Object.entries(keys).flatMap(([area,rows])=>rows.map(key=>({
  area:area as typeof score.items[number]['area'],key,label:key,detail:key+' evidence',
  credit:key==='birthday'?'NA' as const:key==='closing'?'PENDING' as const:key==='execution'?'UNCONFIRMED' as const:
   key==='opening'?0.5:key==='inspections'?24/30:1,
  ...(['preflight','birthday'].includes(key)?{preflightCount:1}:{})
 })));
 const reading=houseDayScore(score.date,asOf,'LIVE',inputs);
 const html=renderToStaticMarkup(<HouseScoreDetails score={reading} busy={false} failed={false} refresh={()=>{}}/>);
 for(const key of ['score','lost',...inputs.map(i=>i.key)]){
  const sections=html.split('data-score-field="'+key+'"');
  expect(sections).toHaveLength(2);
  expect(sections[1].split('</details>')[0]).toMatch(/^><summary>.*<\/summary><p>.+<\/p>$/);
 }
 expect(html).not.toContain('This check uses the recorded result');
 expect(html).toContain('a late one costs 0.5');
 expect(html).toContain('DOB means date of birth');
 expect(html).toContain('The House lost 20%');
 expect(html).toContain('This item is excluded from scoring.');
 expect(html).toContain('The evidence is incomplete');
 expect(html).toContain('This check is still open');
});

it('explains the restricted total without revealing private fields or treating it as a missed check',()=>{
 const restricted=houseDayScore(score.date,asOf,'LIVE',[
  {area:'Operations',key:'restricted',label:'Other House checks',detail:'Restricted',credit:0}
 ]);
 const html=renderToStaticMarkup(<HouseScoreDetails score={restricted} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html).toContain('deductions outside your access');
 expect(html).not.toMatch(/Bar sales|opening checks|occupancy|date of birth|full value/);
});

it('shows daily losses alongside assessed weekly points without scaling losses to the assessed share',()=>{
 const reading=houseDayScore(score.date,asOf,'LIVE',[
  {area:'Activities',key:'preflight',label:'Event preflight',detail:'Karaoke',credit:0,preflightCount:1,units:{missed:1,due:1}},
  {area:'Front Desk',key:'birthday',label:'Birthday preflight',detail:'Guest presence unconfirmed',credit:'NA',preflightCount:1},
  {area:'Bar',key:'opening',label:'17:30 group reminder',detail:'Missing',credit:0},
  {area:'Operations',key:'inspections',label:'Inspections',detail:'25/31 passed',credit:25/31,units:{missed:6}}
 ],3);
 const html=renderToStaticMarkup(<HouseScoreDetails score={reading} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html).toContain('Daily House score');
 expect(html).toContain('Provisional score</small><b>94%');
 expect(html).toContain('Points lost</small><b>6.5</b>');
 expect(html).toContain('Assessed so far</small><b>13.5 / 100 weekly points');
 expect(html).toContain('up to 53.15 points');
 expect(html).toContain('6 missed × 0.50 = 3 points');
 expect(html).toContain('2.50 points once per birthday');
 expect(html).toContain('even if both preflight and care were missed');
 expect(html).toContain('combined daily limit is 3.75 points');
 expect(html).not.toMatch(/lost its full value|shares its weight|The House lost [\d.]+%/);
});

it('keeps the fixed score assessment and the capped inspection loss visible to a limited role',()=>{
 const reading=houseDayScore(score.date,asOf,'LIVE',[
  {area:'Operations',key:'inspections',label:'Inspections',detail:'0/25 passed',credit:0,units:{missed:25}},
  {area:'Bar',key:'sales',label:'Bar sales',detail:'Private result',credit:0}
 ],3);
 const full=renderToStaticMarkup(<HouseScoreDetails score={reading} busy={false} failed={false} refresh={()=>{}}/>);
 expect(full).toContain('percentage shortfall against expected sales so far');
 const limited={...reading,items:[reading.items[0],{area:'Operations' as const,key:'restricted',label:'Other House checks',detail:'Restricted',state:'PARTIAL' as const,credit:0,lost:reading.items[1].lost}]};
 const html=renderToStaticMarkup(<HouseScoreDetails score={limited} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html).toContain('16.67 / 100 weekly points');
 expect(html).toContain('The daily limit keeps the loss at 10 points');
 expect(html).toContain('deductions outside your access');
 expect(html).not.toMatch(/Bar sales|Private result|sales pace|opening checks/);
});

it('explains the same point shortfall and 14:00 deadline without the old weekly cap',()=>{
 const today=houseDayScore('2026-12-28',asOf,'LIVE',[
  {key:'occupancy',area:'Rooms',label:'House occupancy',detail:'80% occupied',credit:80/90},
  {key:'inspections',area:'Operations',label:'Turnover inspections',detail:'1 missed',credit:0,units:{missed:1}}
 ],4);
 const html=renderToStaticMarkup(<HouseScoreDetails score={today} busy={false} failed={false} refresh={()=>{}}/>);
 for(const text of ['90%','10.5','−10 pts','−0.5 pts','14:00','Each percentage point below 90%','Checks assessed'])expect(html).toContain(text);
 expect(html).not.toMatch(/53.15|3.57|1.79|weekly points/);
});

it('explains overdue repairs and offers the live queue only to team-wide readers',()=>{
 const reading=houseDayScore('2026-12-28',asOf,'LIVE',[{area:'Operations',key:'maintenance',label:'Overdue repairs',
   detail:'1 normal · 0 urgent · 0 critical',credit:0,units:{missed:0,normal:1}}],4);
 const html=()=>renderToStaticMarkup(<HouseScoreDetails score={reading} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html()).toContain('0.50 points each after 72 hours');
 expect(html()).toContain('−0.5 pts');
 expect(html()).not.toContain('filter=score');
 reading.items[0].canViewRepairs=true;
 expect(html()).toContain('/tools/maintenance?filter=score');
});
