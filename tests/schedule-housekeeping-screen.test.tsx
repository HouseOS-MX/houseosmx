import {housekeepingPositions} from '@/domain/schedule-housekeeping';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import SchedulePage from '@/app/tools/schedule/page';
import {saveResponsibilityDefinition} from '@/domain/schedule-responsibility-definitions';
import {assignResponsibility,changeResponsibilityTimes,ensureOperatingWeek} from '@/domain/schedule-responsibilities';
import type {ToolsState} from '@/domain/tools';

const m=vi.hoisted(()=>({state:null as ToolsState|null,permissions:'ALL' as 'ALL'|string[],times:vi.fn(),update:vi.fn()}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name}:{name:string})=><span>{name}</span>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:m.permissions,properties:['8335835769864192']},user:{displayName:'Synthetic Manager'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:m.state,sync:{revision:1,status:'SYNCED'},changeResponsibilityTimes:m.times,updateScheduleAssignment:m.update})}));
const week='2026-11-09',names=['Estefanía','Lupita','Patty','Justin','Joselyn'];
const plan:(string|null)[][]=[['08-16','10-14',null,'11-19','09-17','08-16','10-18'],['09-17','09-17','09-17','10-14',null,'09-17','09-17'],['10-14',null,'08-16','08-16','08-16','08-16','08-16'],[null,'10-18','11-19','10-18','10-18','10-18','10-14'],['11-19','11-19','10-14',null,'11-19','11-19','11-19']];
function fixture(recurring=false){let s:ToolsState={scheduleStatus:'DRAFT',schedulePublications:{},scheduleAssignments:[],people:names.map((name,i)=>({id:'SYN-'+i,name,phone:'',active:true,primaryFunction:'Cleaning',functions:['Cleaning']})),calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};s=ensureOperatingWeek(s,week);
 for(let i=0;i<5;i++)s=saveResponsibilityDefinition(s,{department:'Cleaning',name:'Housekeeping '+(i+1),start:'',end:'',dailyHours:true,weekdays:[0,1,2,3,4,5,6],oneDay:false,effectiveFrom:week,active:true},()=>recurring?housekeepingPositions[i]:`RSP-HK-${i}`);
 if(recurring)return s;
 for(let i=0;i<5;i++)for(let day=0;day<7;day++){const value=plan[i][day];if(!value)continue;const date=`2026-11-${9+day<10?'0':''}${9+day}`,[start,end]=value.split('-').map(v=>v+':00');s=changeResponsibilityTimes(s,week,`RSP-HK-${i}`,date,start,end);s=assignResponsibility(s,week,`RSP-HK-${i}`,date,'SYN-'+i,()=>`SYN-${i}-${day}`);if(value==='10-14')s={...s,scheduleAssignments:s.scheduleAssignments.map(r=>r.id===`SYN-${i}-${day}`?{...r,notes:'Apoyo'}:r)};}
 return JSON.parse(JSON.stringify(s)) as ToolsState;
}
let view:ReactTestRenderer;
const text=(n:any):string=>typeof n==='string'?n:(n?.children??[]).map(text).join('');
const button=(label:string)=>view.root.findAllByType('button').find(n=>text(n)===label)!;
beforeEach(async()=>{vi.useFakeTimers();vi.setSystemTime('2026-11-09T18:00:00Z');vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(async()=>Response.json({events:[],revision:1})));m.state=fixture();m.permissions='ALL';m.times.mockReset().mockResolvedValue(undefined);m.update.mockReset().mockResolvedValue(undefined);await act(async()=>{view=create(<SchedulePage/>)});await act(async()=>button('Housekeeping').props.onClick());});
afterEach(async()=>{await act(async()=>view.unmount());vi.useRealTimers();vi.unstubAllGlobals();});
it('actual Schedule caller renders exactly five reusable columns, all names, 30 assignments, five Apoyo labels and five blank rest days after reload',async()=>{
 const columns=view.root.findAllByProps({className:'responsibility-headings'})[0].findAllByType('th');expect(columns).toHaveLength(5);expect(view.root.findAllByProps({className:'responsibility-person'})).toHaveLength(30);expect(text(view.root).match(/Apoyo/g)).toHaveLength(5);for(const name of names)expect(text(view.root)).toContain(name);
 expect(view.root.findAllByType('button').filter(n=>text(n)==='+ Add shift'&&String(n.props['aria-label']).startsWith('Adjust Housekeeping'))).toHaveLength(5);
 await act(async()=>{view.unmount();m.state=JSON.parse(JSON.stringify(m.state));view=create(<SchedulePage/>)});await act(async()=>button('Housekeeping').props.onClick());expect(view.root.findAllByProps({className:'responsibility-person'})).toHaveLength(30);
 if(process.env.C_SCHEDULE_EVIDENCE_DIR){const out=process.env.C_SCHEDULE_EVIDENCE_DIR,convert=(n:any):any=>n===null?null:typeof n==='string'?n:React.createElement(n.type,Object.fromEntries(Object.entries(n.props).filter(([k])=>!k.startsWith('on'))),...(n.children??[]).map(convert));const css=readFileSync(resolve('src/app/schedule-tools.css'),'utf8');writeFileSync(resolve(out,'five-column-preview.html'),'<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px Arial;background:#f3f0e7;color:#20241f;margin:16px}button,input,select{font:inherit}'+css+'</style><body><h1>ISOLATED PREVIEW — NOT SAVED TO PRODUCTION</h1><p>November 9–15, 2026 · five reusable positions · 30 shifts · 220 hours · 5 Apoyo · 5 rest days</p>'+renderToStaticMarkup(convert(view.toJSON()))+'</body></html>');writeFileSync(resolve(out,'synthetic-saved-readback.json'),JSON.stringify(m.state,null,2));}
});
it('future week keeps the same five columns, no assignments or inherited hours, and requires explicit dated hours before assignment',async()=>{await act(async()=>button('Next →').props.onClick());expect(view.root.findAllByProps({className:'responsibility-headings'})[0].findAllByType('th')).toHaveLength(5);expect(view.root.findAllByProps({className:'responsibility-person'})).toHaveLength(0);expect(view.root.findAllByType('button').filter(n=>text(n)==='+ Add shift'&&String(n.props['aria-label']).startsWith('Adjust Housekeeping'))).toHaveLength(35);expect(view.root.findAllByType('button').some(n=>String(n.props['aria-label']??'').startsWith('Assign Housekeeping'))).toBe(false);});
it('daily-hours editor uses an explicit Save and does not save or repeat hours merely by opening it',async()=>{await act(async()=>view.root.findByProps({'aria-label':'Adjust Housekeeping 1 2026-11-11 times'}).props.onClick());expect(button('Save shift')).toBeDefined();expect(text(view.root)).toContain('Blank days remain unscheduled');expect(m.times).not.toHaveBeenCalled();});
it('shift-only access cannot manage the permanent setup',async()=>{m.permissions=['SCHEDULE_VIEW_ALL','SHIFT_EDIT','SHIFT_ASSIGN','SHIFT_CREATE'];await act(async()=>view.update(<SchedulePage/>));expect(view.root.findAllByType('button').some(n=>text(n)==='Edit responsibilities')).toBe(false);});
it('uses the existing dated context to unlock both missing Monday cells only in DEVELOPMENT',async()=>{
 vi.setSystemTime('2026-11-10T18:00:00Z');m.state!.scheduleAssignments=m.state!.scheduleAssignments.filter(r=>r.id!=='SYN-2-0'&&r.id!=='SYN-4-0');for(const key of ['RSP-HK-2:2026-11-09','RSP-HK-4:2026-11-09'])delete m.state!.scheduleTemplateWeeks![0].overrides[key];
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({events:[],revision:1,developmentAmendments:true})));await act(async()=>{view.unmount();view=create(<SchedulePage/>)});await act(async()=>button('Housekeeping').props.onClick());
 for(const position of [3,5]){const control=view.root.findByProps({'aria-label':`Adjust Housekeeping ${position} 2026-11-09 times`});expect(control.props.disabled).toBe(false);await act(async()=>control.props.onClick());expect(button('Save shift')).toBeDefined();await act(async()=>button('Cancel').props.onClick());}
 expect(text(view.root)).toContain('planned staffing is not proof of attendance');expect(m.times).not.toHaveBeenCalled();
 m.permissions=['SCHEDULE_PROPERTY_VIEW'];await act(async()=>view.update(<SchedulePage/>));expect(view.root.findByProps({'aria-label':'Adjust Housekeeping 3 2026-11-09 times'}).props.disabled).toBe(true);
});

it('shows the six Housekeeping time columns with no automatic staff selection or save',async()=>{
 await act(async()=>view.unmount());
 m.state=fixture(true);
 vi.setSystemTime('2026-12-28T18:00:00Z');
 await act(async()=>{view=create(<SchedulePage/>);});
 await act(async()=>button('Housekeeping').props.onClick());
 const headings=view.root.findAllByProps({className:'responsibility-headings'})[0].findAllByType('th');
 expect(headings.map(text)).toEqual(['08:00–16:00','10:00–18:00 A','10:00–18:00 B','09:00–17:00','11:00–19:00','10:00–14:00']);
 expect(view.root.findAllByProps({className:'responsibility-person'})).toHaveLength(0);
 const openings=view.root.findAllByType('button').filter(n=>n.props['aria-label']?.startsWith('Assign Housekeeping '));
 expect(openings).toHaveLength(29);
 await act(async()=>openings[0].props.onClick());
 expect(view.root.findByProps({'aria-label':'Housekeeping 1 2026-12-28 person'}).props.value).toBe('');
 expect(m.times).not.toHaveBeenCalled();
 expect(m.update).not.toHaveBeenCalled();
 const picker=view.root.findByProps({'aria-label':'Housekeeping 1 2026-12-28 person'});
 await act(async()=>picker.props.onChange({target:{value:'SYN-0'}}));
 expect(m.times).toHaveBeenCalledTimes(1);
 expect(m.times).toHaveBeenCalledWith('2026-12-28',housekeepingPositions[0],'2026-12-28','08:00','16:00','SYN-0');
});
