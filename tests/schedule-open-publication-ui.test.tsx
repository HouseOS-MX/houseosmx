import React,{useState} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import SchedulePage from '@/app/tools/schedule/page';
import {ToolsRuntimeProvider} from '@/components/ToolsRuntime';
import type {ToolsState} from '@/domain/tools';
import type {AccessProfile} from '@/config/access/permissions';
import {openCoverageFixture,fixtureAcknowledgement,openWeek} from './fixtures/schedule-open-coverage';
import {publishScheduleWeek} from '@/domain/schedule-commands';
import {scheduleWeekSnapshot} from '@/domain/schedule-week-reset';
import {templateEqual} from '@/domain/schedule-templates';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
vi.mock('next/navigation',()=>({usePathname:()=>'/tools/schedule'}));
const model=vi.hoisted(()=>({state:null as ToolsState|null,permissions:'ALL' as AccessProfile['permissions']}));
const user={id:'synthetic-owner',role:'Owner',displayName:'Synthetic publisher',userCode:'synthetic'},profile=():AccessProfile=>({id:'synthetic',mode:'USER',label:'Synthetic',permissions:model.permissions,properties:['8335835769864192']});
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user,profile:profile(),verification:'AUTHENTICATED'})}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name}:{name:string})=><span>{name}</span>}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:()=>{const [state,setState]=useState(model.state!),[revision,setRevision]=useState(7);return {state,sync:{status:'SYNCED',revision},commit:vi.fn(),acceptCanonical:(value:{state:ToolsState;revision:number})=>{setState(value.state);setRevision(value.revision)}}}}));
let canonical:ToolsState,view:ReactTestRenderer|undefined,patches:number,loseReply:boolean,unavailable:boolean;
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join('');
const all=()=>text(view!.toJSON()),button=(label:string)=>view!.root.findAllByType('button').find(node=>text(node)===label)!;
const mount=async()=>act(async()=>{model.state=canonical;view=create(<ToolsRuntimeProvider><SchedulePage/></ToolsRuntimeProvider>)});
const preview=async()=>act(async()=>button('Share with team').props.onClick());
const acknowledge=async()=>act(async()=>view!.root.findByProps({'aria-label':'Publication confirmation'}).findByType('input').props.onChange({target:{checked:true}}));
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-30T18:00:00Z'));vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);canonical=openCoverageFixture();patches=0;loseReply=false;unavailable=false;model.permissions='ALL';establishClientSecurity(user,profile());
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,options?:RequestInit)=>{
  const url=String(input);if(url.startsWith('/api/schedule?'))return Response.json({events:[],revision:patches?8:7});
  if(url==='/api/schedule'&&options?.method==='PATCH'){
   patches++;const body=JSON.parse(String(options.body));expect(body.mode).toBe('PUBLISH');expect(body.week).toBe(openWeek);
   if(!templateEqual(scheduleWeekSnapshot(canonical,openWeek),body.expectedWeek))return Response.json({ok:false,error:'This week changed after review. Reopen the publication confirmation; nothing was saved.'},{status:409});
   canonical=publishScheduleWeek(canonical,body.week,'PUBLISHED',user.displayName,body.openCoverage);if(loseReply)throw Error('lost reply');return Response.json({ok:true,revision:8});
  }
  if(url==='/api/shared/tools'){if(unavailable)throw Error('read unavailable');return Response.json({scope:'tools',state:canonical,revision:patches?8:7,updatedAt:'2026-11-30T18:00:00Z',updatedBy:user.displayName});}throw Error('Unexpected request '+url);
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals();});
it('shows the 97 confirmed shifts and exact required Sunday Open before the deliberate acknowledgement, and Cancel makes no write',async()=>{
 await mount();await preview();const review=view!.root.findByProps({'aria-label':'Publication confirmation'});expect(text(review)).toContain('97 confirmed shifts');expect(text(review)).toMatch(/Open · required · unassigned.*2026-12-06.*16:00–21:00.*FD Volunteer PM/);expect(button('Publish confirmed shifts with Open coverage').props.disabled).toBe(true);expect(patches).toBe(0);await act(async()=>button('Cancel').props.onClick());expect(view!.root.findAllByProps({'aria-label':'Publication confirmation'})).toHaveLength(0);expect(patches).toBe(0);
});
it('sends one acknowledged publication, finds 97 canonical published shifts, and retains Open after a read-only Staff remount',async()=>{
 await mount();await preview();await acknowledge();expect(button('Publish confirmed shifts with Open coverage').props.disabled).toBe(false);await act(async()=>button('Publish confirmed shifts with Open coverage').props.onClick());expect(patches).toBe(1);expect(all()).toContain('Confirmed shifts shared with team.');expect(all()).toContain('Shared with team');expect(text(view!.root.findByProps({'aria-label':'Published Open coverage'}))).toMatch(/2026-12-06.*Front Desk.*16:00–21:00.*FD Volunteer PM/);expect(canonical.scheduleAssignments.filter(row=>row.status==='PUBLISHED')).toHaveLength(97);expect(fixtureAcknowledgement(canonical).issues).toHaveLength(1);
 await act(async()=>view!.unmount());view=undefined;model.permissions=['SCHEDULE_PROPERTY_VIEW'];establishClientSecurity(user,profile());await mount();expect(button('Share with team')).toBeUndefined();expect(all()).toContain('Read only · Synced');expect(text(view!.root.findByProps({'aria-label':'Published Open coverage'}))).toContain('2026-12-06');expect(patches).toBe(1);
});
it('does not silently publish an intervening edit and preserves the review and original shift',async()=>{
 await mount();await preview();await acknowledge();canonical={...canonical,scheduleAssignments:canonical.scheduleAssignments.map((row,i)=>i===0?{...row,notes:'New human edit'}:row)};await act(async()=>button('Publish confirmed shifts with Open coverage').props.onClick());expect(all()).toContain('This week changed after review');expect(canonical.scheduleAssignments.every(row=>row.status==='DRAFT')).toBe(true);expect(canonical.scheduleAssignments[0].notes).toBe('New human edit');expect(patches).toBe(1);expect(view!.root.findByProps({'aria-label':'Publication confirmation'})).toBeTruthy();
});
it('keeps uncertain publication checking read-only and preserves Open after original saved proof is available',async()=>{
 loseReply=true;unavailable=true;await mount();await preview();await acknowledge();await act(async()=>button('Publish confirmed shifts with Open coverage').props.onClick());expect(all()).toContain('Save unconfirmed');expect(canonical.scheduleAssignments.filter(row=>row.status==='PUBLISHED')).toHaveLength(97);expect(patches).toBe(1);unavailable=false;await act(async()=>button('Check saved schedule').props.onClick());expect(patches).toBe(1);expect(all()).toContain('Confirmed shifts shared with team.');expect(view!.root.findAllByProps({'aria-label':'Publication confirmation'})).toHaveLength(0);expect(text(view!.root.findByProps({'aria-label':'Published Open coverage'}))).toContain('2026-12-06');
});
it('does not offer an Open-coverage exception for an invalid Person assignment',async()=>{canonical.people[0].active=false;await mount();await preview();expect(view!.root.findAllByProps({'aria-label':'Publication confirmation'})).toHaveLength(0);expect(patches).toBe(0);expect(all()).toContain('not eligible');});
