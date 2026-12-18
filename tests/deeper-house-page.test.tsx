import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import AutomationPage from '@/app/operations/automation/page';

vi.mock('next/link',()=>({default:({prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=><a {...props}/>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({verification:'AUTHENTICATED'})}));
let tree:ReactTestRenderer|undefined,visibility='visible',fetcher:ReturnType<typeof vi.fn>;
const listeners=new Set<()=>void>();
const times=new Map<number,()=>void>();let timer=0;
const model={ok:true,asOf:'2026-12-03T02:00:00Z',currentRelevance:{status:'ESTABLISHED',uncertain:0},requirementPopulation:{total:0,visible:0,status:'COMPLETE'},
 metrics:{needsAttention:0,atRisk:0,awaitingVerification:0,withoutStandard:0},attentionSummary:{needsAttention:0,atRisk:0},requirements:[],changes:[],doing:[],understands:[],patterns:[],guestConsequenceVerification:{counts:{verificationRequired:0,unassigned:0,genuinelyOpen:0,ambiguous:0},items:[]}};
const revenue={ok:true,asOf:model.asOf,status:'LIVE',policy:null,upgradeOpportunities:[],eventCheckpoints:[],warnings:[]};
const screen=()=>JSON.stringify(tree!.toJSON());
const load=async()=>act(async()=>{tree=create(<AutomationPage/>);});
const tick=async()=>act(async()=>{await Promise.all([...times.values()].map(callback=>callback()));});
const htmlText=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(htmlText).join('');
const toggleRevenue=async(open:boolean)=>act(async()=>{
 const disclosure=tree!.root.findAllByType('details').find(el=>htmlText(el.findByType('summary'))==='Revenue intelligence')!;
 disclosure.props.onToggle({currentTarget:{open}});
});
beforeEach(()=>{
 visibility='visible';timer=0;listeners.clear();times.clear();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('document',{get visibilityState(){return visibility;},addEventListener:(_:string,cb:()=>void)=>listeners.add(cb),removeEventListener:(_:string,cb:()=>void)=>listeners.delete(cb)});
 vi.stubGlobal('window',{setInterval:(cb:()=>void)=>{times.set(++timer,cb);return timer;},clearInterval:(id:number)=>times.delete(id)});
 fetcher=vi.fn(async(url:string)=>Response.json(url==='/api/deeper-house'?model:revenue));vi.stubGlobal('fetch',fetcher);
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();});
describe('Deeper House',()=>{
 it('shows a historical desk closure without asking for verification again',async()=>{
  const row={requirementId:'closed',observation:'Complaint · Example',requiredOutcome:'Confirm guest recovery',status:'WAITING_VERIFICATION',verify:true};
  fetcher.mockResolvedValueOnce(Response.json({...model,review:{rows:[],repeats:[],sampleSize:1,
   pastWork:[{row,reason:'Handled at Front Desk · No follow-up required',deskClosedAt:'2026-12-01T20:00:00Z'}]}}));
  await load();
  const archive=tree!.root.findAllByType('details').find(el=>htmlText(el.findByType('summary')).startsWith('Past work'))!;
  expect(htmlText(archive)).toContain('Complaint · Example');
  expect(htmlText(archive)).toContain('No follow-up required');
  expect(htmlText(archive)).not.toMatch(/To verify|Waiting verification|Confirm guest recovery/i);
  expect(archive.findByType('a').props.href).toBe('/operations/requirements/closed');
 });
 it('starts with one operational read and fetches revenue only while explicitly open and visible',async()=>{
  await load();expect(fetcher.mock.calls.map(c=>c[0])).toEqual(['/api/deeper-house']);
  expect(tree!.root.findAllByType('h2').map(node=>node.children.join(''))).toEqual(['Required outcomes','Recent changes']);
  await toggleRevenue(true);expect(fetcher.mock.calls.map(c=>c[0])).toEqual(['/api/deeper-house','/api/revenue/opportunities']);
  await toggleRevenue(false);await tick();expect(fetcher.mock.calls.filter(c=>c[0]==='/api/revenue/opportunities')).toHaveLength(1);
  visibility='hidden';const last=fetcher.mock.calls.length;await tick();expect(fetcher).toHaveBeenCalledTimes(last);
  visibility='visible';await act(async()=>{await Promise.all([...listeners].map(cb=>cb()));});expect(fetcher).toHaveBeenCalledTimes(last+1);
 });
 it('never claims an empty queue while loading, on first read failure, or when source relevance is incomplete',async()=>{
  let respond!:(r:Response)=>void;fetcher.mockImplementationOnce(()=>new Promise<Response>(resolve=>{respond=resolve;}));
  await load();expect(screen()).toContain('Reading current work');expect(screen()).not.toContain('No current requirements');
  await act(async()=>respond(Response.json({ok:false,error:'Canonical population unavailable'},{status:503})));
  expect(screen()).toContain('Current work is unavailable');expect(screen()).not.toContain('No current requirements');expect(screen()).not.toContain('0 need attention');
  fetcher.mockResolvedValueOnce(Response.json({...model,currentRelevance:{status:'INCOMPLETE',uncertain:7}}));await tick();
  expect(screen()).toContain('7 requirements need source confirmation');expect(screen()).toContain('Current action totals are unconfirmed');
  expect(screen()).not.toContain('No current requirements need attention');expect(screen()).not.toContain('No displayed verification records');
  fetcher.mockResolvedValueOnce(Response.json(model));await tick();expect(screen()).toContain('No current requirements need attention');
 });
 it('shows paused alert counts separately from the retained work and never reconstructs alerts from the operational total',async()=>{
  const retained={...model,metrics:{...model.metrics,needsAttention:7,atRisk:7,awaitingVerification:2}};
  fetcher.mockResolvedValueOnce(Response.json(retained));await load();
  const labels=()=>tree!.root.findAllByType('p').map(htmlText);
  expect(labels()).toContain('Alerts · 0 need attention · 0 at risk');
  expect(labels()).toContain('2 awaiting verification');
  fetcher.mockResolvedValueOnce(Response.json({...retained,attentionSummary:undefined}));await tick();
  expect(labels()).toContain('Alerts · — need attention · — at risk');
 });
 it('retains the timestamp and evidence on a temporary outage and clears private rows after a denial',async()=>{
  const item={requirementId:'case/a',requiredOutcome:'Check the guest outcome',observation:'Saved evidence',owner:'Reception',deadline:'2026-12-04T02:00:00Z',priority:'HIGH',status:'IN_PROGRESS'};
  fetcher.mockResolvedValueOnce(Response.json({...model,requirements:[item],requirementPopulation:{status:'COMPLETE',total:1,visible:1},metrics:{...model.metrics,needsAttention:1}}));
  await load();expect(tree!.root.findByProps({'aria-label':'Open Requirement Saved evidence'}).props.href).toBe('/operations/requirements/case%2Fa');
  fetcher.mockResolvedValueOnce(Response.json({ok:false,error:'Temporary outage'},{status:503}));await tick();
  expect(screen()).toContain('Last confirmed');expect(screen()).toContain('Saved evidence');
  fetcher.mockResolvedValueOnce(Response.json({ok:false,error:'Permission denied'},{status:403}));await tick();
  expect(screen()).not.toContain('Saved evidence');expect(screen()).toContain('Access to these records could not be verified.');
 });
 it('keeps unavailable revenue separate from the operational work and never replaces an unavailable scan with zero opportunities',async()=>{
  await load();fetcher.mockResolvedValueOnce(Response.json({...revenue,status:'UNAVAILABLE',warnings:['Forward source unavailable']}));
  await toggleRevenue(true);expect(screen()).toContain('Forward source unavailable');expect(screen()).not.toContain('No current opportunities');
  expect(screen()).toContain('No current requirements need attention');
 });
});
