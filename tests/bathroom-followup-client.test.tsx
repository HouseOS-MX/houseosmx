import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import Page from '@/app/operations/housekeeping/conditions/page';
import {startTestDraftSession} from './helpers/staff-draft-session';
const photos=vi.hoisted(()=>new Map<string,File>());
vi.mock('@/lib/staff-draft-photo',()=>({saveDraftPhoto:async(id:string,file:File)=>{photos.set(id,file);},readDraftPhoto:async(id:string)=>photos.get(id)||null,removeDraftPhoto:async(id:string)=>{photos.delete(id);}}));
import {BathroomReportCard} from '@/components/BathroomReportCard';

let tree:ReactTestRenderer,interval:()=>void,status:number,readerKey:string;
const uploads:string[]=[],id='synthetic-report';
const snapshot=()=>({ok:true,readerKey,canReport:true,requirements:[{id,subjectId:'Synthetic bathroom',status:'OPEN',policy:{},observation:'Synthetic failure',ownerFunction:'Cleaning',requiredOutcome:'Physical re-check'}],followups:[{requirementId:id,owner:{function:'Cleaning',personId:null,name:null},reportedAt:'2026-11-16T12:00:00Z',reportedBy:'Synthetic Reporter',progress:null,blocker:null,blockingRepairs:0,repairsVisible:false,repairs:[],photos:[],requests:{state:'AVAILABLE',items:[]},historyLimited:false,canAttachPhoto:true,canLinkRequest:true,canVerify:true,canOpenRequirement:false,canOpenMoney:false}]});
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const card=()=>tree.root.findByType(BathroomReportCard);
const input=(placeholder:string)=>tree.root.findAllByType('input').find(e=>e.props.placeholder===placeholder)!;
const fileInput=()=>tree.root.findAllByType('input').find(e=>e.props.type==='file')!;
const button=(text:string)=>tree.root.findAllByType('button').find(e=>e.props.children===text)!;
beforeEach(async()=>{
 status=200;readerKey='synthetic-manager-context';uploads.length=0;vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{search:'',href:'http://synthetic.invalid/'},history:{replaceState:vi.fn()},setInterval:(callback:()=>void)=>{interval=callback;return 1},clearInterval:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  if(url==='/api/housekeeping/stayover')return Response.json({ok:true,requirements:[],stayovers:[],source:{status:'LIVE'},date:'2026-11-16'});
  if(url==='/api/housekeeping/condition/photos'){
   const uploadId=String((init!.body as FormData).get('uploadId'));uploads.push(uploadId);
   return uploads.length===1?Response.json({ok:false,error:'Synthetic receipt unavailable after commit'},{status:503}):Response.json({ok:true,photo:{uploadId}},{status:201});
  }
  if(url.startsWith('/api/housekeeping/condition'))return status===200?Response.json(snapshot()):Response.json({error:status===403?'Access denied':'Saved evidence temporarily unavailable'},{status});
  throw Error('Unexpected source read');
 }));
 await act(async()=>{tree=create(<Page/>);await flush()});
});
afterEach(async()=>{await act(async()=>tree?.unmount());vi.unstubAllGlobals()});
async function fillDraft(){await act(async()=>{
 fileInput().props.onChange({target:{files:[new File(['synthetic'],'retained.png',{type:'image/png'})]}});
 input('PR-… or CR-…').props.onChange({target:{value:'PR-retained-reference'}});
 tree.root.findByType('textarea').props.onChange({target:{value:'Retained physical inspection note'}});
});}
it('a failed background read retains mounted photo/request/note drafts and the original retry identity, pauses writes and recovers',async()=>{
 await fillDraft();await act(async()=>{await button('Save photo to report').props.onClick();await flush()});expect(uploads).toHaveLength(1);const originalCard=card();
 status=503;await act(async()=>{interval();await flush()});
 expect(card()).toBe(originalCard);expect(input('PR-… or CR-…').props.value).toBe('PR-retained-reference');expect(tree.root.findByType('textarea').props.value).toBe('Retained physical inspection note');expect(fileInput().props.disabled).toBe(true);expect(button('Save photo to report').props.disabled).toBe(true);expect(button('Link existing request').props.disabled).toBe(true);expect(button('Verify bathroom acceptable').props.disabled).toBe(true);
 expect(JSON.stringify(tree.toJSON())).toContain('Retained report details are unconfirmed');
 status=200;await act(async()=>{button('Retry saved bathroom evidence').props.onClick();await flush()});
 expect(card()).toBe(originalCard);expect(button('Save photo to report').props.disabled).toBe(false);
 await act(async()=>{await button('Save photo to report').props.onClick();await flush()});expect(uploads).toHaveLength(2);expect(uploads[1]).toBe(uploads[0]);expect(JSON.stringify(tree.toJSON())).toContain('Photo save confirmed.');
});
it.each([401,403])('confirmed denial %i removes protected report and drafts instead of retaining them',async denial=>{
 await fillDraft();status=denial;await act(async()=>{interval();await flush()});expect(tree.root.findAllByType(BathroomReportCard)).toHaveLength(0);
 status=200;await act(async()=>{button('Retry saved bathroom evidence').props.onClick();await flush()});expect(input('PR-… or CR-…').props.value).toBe('');expect(tree.root.findByType('textarea').props.value).toBe('');expect(button('Save photo to report').props.disabled).toBe(true);
});
it('a successful response for a different identity/permission context cannot inherit an earlier draft',async()=>{
 await fillDraft();const original=card();readerKey='synthetic-different-security-context';await act(async()=>{interval();await flush()});expect(card()).not.toBe(original);expect(input('PR-… or CR-…').props.value).toBe('');expect(tree.root.findByType('textarea').props.value).toBe('');expect(button('Save photo to report').props.disabled).toBe(true);
});

it('reopens the selected file and work note under the same reader and retries the original upload',async()=>{
 await act(async()=>startTestDraftSession());await fillDraft();
 await act(async()=>{await button('Save photo to report').props.onClick();await flush()});
 const original=uploads[0];await act(async()=>tree.unmount());
 await act(async()=>{tree=create(<Page/>);await flush()});
 expect(input('PR-… or CR-…').props.value).toBe('PR-retained-reference');
 expect(tree.root.findByType('textarea').props.value).toBe('Retained physical inspection note');
 expect(button('Save photo to report').props.disabled).toBe(false);
 await act(async()=>{await button('Save photo to report').props.onClick();await flush()});
 expect(uploads).toEqual([original,original]);expect(photos.has(original)).toBe(false);
});
