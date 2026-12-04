import {teamExperience} from '@/lib/team-experience';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
const access=vi.hoisted(()=>({user:{id:'synthetic-operator',role:'Reception'},profile:{id:'synthetic',label:'Synthetic',mode:'USER',properties:['8335835769864192'],permissions:['USER_VIEW','SCHEDULE_PROPERTY_VIEW','HOUSE_COVERAGE_VIEW']} as AccessProfile,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>access}));
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
const photoStorage=vi.hoisted(()=>new Map<string,File>());
vi.mock('@/lib/staff-draft-photo',()=>({
 saveDraftPhoto:async(id:string,file:File)=>{photoStorage.set(id,file);},
 readDraftPhoto:async(id:string)=>photoStorage.get(id)||null,
 removeDraftPhoto:async(id:string)=>{photoStorage.delete(id);}
}));
import {StaffPhotoEditor} from '@/components/StaffPhotoEditor';
const oldVersion='11111111-1111-4111-8111-111111111111',newVersion='22222222-2222-4222-8222-222222222222',otherVersion='33333333-3333-4333-8333-333333333333';
const snapshot=(version=oldVersion,revision=8)=>({version,revision,hasPhoto:true,cleanupPending:false,uploadPending:false});
let tree:ReactTestRenderer|undefined;
const text=(n:any):string=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
const output=()=>text(tree!.toJSON());
const button=(label:string)=>tree!.root.findAllByType('button').find(n=>text(n)===label)!;
const file=new File(['synthetic photo bytes'],'selected-photo.png',{type:'image/png'});
const mount=async(personId='synthetic-person',surface:'PEOPLE'|'SCHEDULE'|'COVERAGE'='PEOPLE')=>{await act(async()=>{tree=create(<StaffPhotoEditor personId={personId} name="Synthetic Person" surface={surface}/>)});};
const select=async()=>{await act(async()=>tree!.root.findByProps({type:'file'}).props.onChange({target:{files:[file]}}));};
const click=async(label:string)=>{await act(async()=>button(label).props.onClick());};
const posts=()=>vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST');
beforeEach(()=>{
 access.user={id:'synthetic-operator',role:'Reception'};access.profile={id:'synthetic',label:'Synthetic',mode:'USER',properties:['8335835769864192'],permissions:['USER_VIEW','SCHEDULE_PROPERTY_VIEW','HOUSE_COVERAGE_VIEW']};access.verification='AUTHENTICATED';
 vi.stubGlobal('window',Object.assign(new EventTarget(),{localStorage:{setItem:vi.fn(),getItem:vi.fn(),removeItem:vi.fn()}}));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(async()=>Response.json(snapshot())));
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();});
it.each(['PEOPLE','SCHEDULE','COVERAGE'] as const)('shows Saving immediately on %s, retains the original image, confirms the exact version and reads it on reopen',async surface=>{
 await mount('synthetic-person',surface);const original=tree!.root.findByType('img').props.src;await select();let finish!:(r:Response)=>void;
 vi.mocked(fetch).mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve})).mockResolvedValueOnce(Response.json(snapshot(newVersion,9)));
 await click('Change photo');expect(output()).toContain('Saving photo');expect(button('Saving…').props.disabled).toBe(true);expect(tree!.root.findByType('img').props.src).toBe(original);expect(output()).not.toContain('Photo saved.');
 await act(async()=>finish(Response.json({ok:true,revision:9,version:newVersion})));expect(output()).toContain('Photo saved. Confirmed');expect(output()).not.toContain('selected-photo.png');expect(posts()).toHaveLength(1);
 expect((posts()[0][1]!.body as FormData).get('photo')).toBe(file);expect((posts()[0][1]!.body as FormData).get('expectedRevision')).toBe('8');expect((posts()[0][1]!.body as FormData).get('surface')).toBe(surface);
 await act(async()=>tree!.unmount());tree=undefined;vi.mocked(fetch).mockResolvedValueOnce(Response.json(snapshot(newVersion,9)));await mount('synthetic-person',surface);expect(tree!.root.findByType('img').props.src).toContain('v=9');expect(posts()).toHaveLength(1);expect(output()).not.toContain('Photo saved.');
});
it('retains a received version receipt and selected file after failed readback, then confirms by GET only',async()=>{
 await mount();await select();const staleSave=button('Change photo').props.onClick;
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,revision:9,version:newVersion})).mockResolvedValueOnce(Response.json({error:'Read unavailable'},{status:503}));await click('Change photo');
 expect(output()).toContain('selected-photo.png');expect(output()).not.toContain('Photo saved.');expect(button('Change photo').props.disabled).toBe(true);
 await act(async()=>staleSave());expect(posts()).toHaveLength(1);
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(snapshot(newVersion,10)));await click('Check whether it saved');expect(output()).toContain('Photo saved. Confirmed');expect(posts()).toHaveLength(1);expect(output()).not.toContain('selected-photo.png');
 expect(window.localStorage.setItem).not.toHaveBeenCalled();
});
it('separates the received upload receipt from pending canonical readback and never shows Saved early',async()=>{
 await mount();await select();const original=tree!.root.findByType('img').props.src;let finish!:(r:Response)=>void;
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,revision:9,version:newVersion})).mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve}));await click('Change photo');
 expect(output()).toContain('Checking saved photo');expect(button('Checking…').props.disabled).toBe(true);expect(output()).toContain('selected-photo.png');expect(tree!.root.findByType('img').props.src).toBe(original);expect(output()).not.toContain('Photo saved.');
 await act(async()=>finish(Response.json(snapshot(newVersion,9))));expect(output()).toContain('Photo saved. Confirmed');expect(posts()).toHaveLength(1);
});
it('never claims a lost-response upload from a changed global revision alone or uploads the retained file twice',async()=>{
 await mount();await select();const staleSave=button('Change photo').props.onClick;vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Response lost'));await click('Change photo');
 expect(output()).toContain('selected-photo.png');expect(output()).toContain('Save outcome unconfirmed');
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(snapshot(newVersion,99)));await click('Check whether it saved');expect(output()).toContain('No save receipt was observed');expect(output()).not.toContain('Photo saved.');expect(button('Change photo').props.disabled).toBe(true);
 await act(async()=>staleSave());expect(posts()).toHaveLength(1);expect(window.localStorage.setItem).not.toHaveBeenCalled();
 await act(async()=>tree!.unmount());tree=undefined;vi.mocked(fetch).mockResolvedValueOnce(Response.json(snapshot(newVersion,99)));await mount();expect(tree!.root.findByType('img').props.src).toContain('v=99');expect(output()).not.toContain('selected-photo.png');expect(output()).not.toContain('Photo saved.');expect(posts()).toHaveLength(1);
});
it.each(['wrong-version','upload-pending','stale-revision'])('retains the file without Saved when readback has %s',async mode=>{
 await mount();await select();vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,revision:9,version:newVersion})).mockResolvedValueOnce(Response.json(mode==='wrong-version'?snapshot(otherVersion,99):mode==='stale-revision'?snapshot(newVersion,8):{...snapshot(newVersion,9),uploadPending:true,cleanupPending:true}));await click('Change photo');
 expect(output()).toContain('Photo save is unconfirmed');expect(output()).toContain('selected-photo.png');expect(output()).not.toContain('Photo saved.');expect(posts()).toHaveLength(1);
});
it('keeps the selected file across temporary verification loss without permitting upload or late confirmation',async()=>{
 await mount();await select();const staleSave=button('Change photo').props.onClick;access.verification='VERIFICATION_UNAVAILABLE';await act(async()=>tree!.update(<StaffPhotoEditor personId="synthetic-person" name="Synthetic Person"/>));expect(output()).toContain('selected-photo.png');expect(tree!.root.findByProps({type:'file'}).props.disabled).toBe(true);await act(async()=>staleSave());expect(posts()).toHaveLength(0);
 access.verification='AUTHENTICATED';await act(async()=>tree!.update(<StaffPhotoEditor personId="synthetic-person" name="Synthetic Person"/>));expect(output()).toContain('selected-photo.png');expect(posts()).toHaveLength(0);
});
it.each(['person','account','permissions','surface','context'])('does not apply an old upload response or retained file under a new %s scope',async mode=>{
 await mount();await select();let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve}));await click('Change photo');
 if(mode==='account')access.user={id:'second-synthetic-operator',role:'Reception'};if(mode==='permissions')access.profile={...access.profile,permissions:[]};
 await act(async()=>tree!.update(<StaffPhotoEditor personId={mode==='person'?'other-person':'synthetic-person'} name="Current Person" surface={mode==='surface'?'SCHEDULE':'PEOPLE'} context={mode==='context'?'other-context':undefined}/>));
 await act(async()=>finish(Response.json({ok:true,revision:9,version:newVersion})));expect(output()).not.toContain('Photo saved.');expect(output()).not.toContain('selected-photo.png');expect(posts()).toHaveLength(1);
});

let timingFrames:Array<()=>void>=[];
const enableTiming=()=>{teamExperience.reset();teamExperience.configure(true,'SYNTHETIC_MOBILE');timingFrames=[];vi.stubGlobal('document',{visibilityState:'visible'});vi.stubGlobal('requestAnimationFrame',(f:()=>void)=>{timingFrames.push(f);return timingFrames.length});};
const paintTiming=async()=>act(async()=>{timingFrames.splice(0).forEach(f=>f());timingFrames.splice(0).forEach(f=>f())});
afterEach(()=>teamExperience.reset());

it('times the original photo save through exact-version recovery and never counts an ordinary hasPhoto remount as reopen proof',async()=>{enableTiming();await mount();await select();vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,revision:9,version:newVersion})).mockResolvedValueOnce(Response.json({error:'Read unavailable'},{status:503}));await click('Change photo');await paintTiming();expect(teamExperience.snapshot().samples).toMatchObject([{flow:'PHOTO',metric:'SAVE',outcome:'UNCONFIRMED'}]);vi.mocked(fetch).mockResolvedValueOnce(Response.json(snapshot(newVersion,10)));await click('Check whether it saved');await paintTiming();expect(teamExperience.snapshot().samples).toMatchObject([{outcome:'CONFIRMED',confirmation:'AFTER_CHECKING'}]);expect(posts()).toHaveLength(1);await act(async()=>tree!.unmount());tree=undefined;await mount();await paintTiming();expect(teamExperience.snapshot().samples).toHaveLength(1)});
it('keeps a photo upload without its original receipt unconfirmed despite a newer populated photo',async()=>{enableTiming();await mount();await select();vi.mocked(fetch).mockRejectedValueOnce(new TypeError('lost reply'));await click('Change photo');await paintTiming();vi.mocked(fetch).mockResolvedValueOnce(Response.json(snapshot(newVersion,99)));await click('Check whether it saved');await paintTiming();expect(teamExperience.snapshot().samples).toMatchObject([{outcome:'UNCONFIRMED'}]);expect(posts()).toHaveLength(1);expect(output()).toContain('No save receipt')});

it('recovers the selected file and an unconfirmed attempt after a staff member reloads',async()=>{
 const data=new Map<string,string>();
 const storage={get length(){return data.size;},key:(i:number)=>[...data.keys()][i],setItem:(k:string,v:string)=>data.set(k,v),getItem:(k:string)=>data.get(k)||null,removeItem:(k:string)=>data.delete(k)};
 vi.stubGlobal('sessionStorage',storage);Object.assign(window,{sessionStorage:storage});
 try{
  establishClientSecurity(access.user,access.profile);
  await mount();await select();
  await act(async()=>tree!.unmount());tree=undefined;await mount();
  expect(output()).toContain('selected-photo.png');
  vi.mocked(fetch).mockRejectedValueOnce(Error('Synthetic lost confirmation'));
  await click('Change photo');expect(posts()).toHaveLength(1);
  await act(async()=>tree!.unmount());tree=undefined;await mount();
  expect(output()).toContain('selected-photo.png');
  expect(button('Change photo').props.disabled).toBe(true);
  await click('Check whether it saved');expect(posts()).toHaveLength(1);
  expect(output()).toContain('No save receipt');
 }finally{
  if(tree){await act(async()=>tree!.unmount());tree=undefined;}
  clearClientSecurity();photoStorage.clear();
 }
});
