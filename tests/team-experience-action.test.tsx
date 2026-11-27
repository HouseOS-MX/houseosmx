import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {teamExperience,type ExperienceToken} from '@/lib/team-experience';
import {useTeamExperienceAction} from '@/lib/use-team-experience-action';

let root:ReactTestRenderer|undefined,frames:Array<()=>void>,api:ReturnType<typeof useTeamExperienceAction>;
function Fixture(){api=useTeamExperienceAction('BRIEF');return <p>Existing operator feedback</p>;}
const paint=async()=>act(async()=>{frames.splice(0).forEach(frame=>frame());frames.splice(0).forEach(frame=>frame());});
beforeEach(()=>{teamExperience.reset();frames=[];vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('document',{visibilityState:'visible'});vi.stubGlobal('requestAnimationFrame',(frame:()=>void)=>{frames.push(frame);return frames.length;});vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Diagnostic action cannot fetch');}));});
afterEach(async()=>{if(root)await act(async()=>root!.unmount());root=undefined;teamExperience.reset();vi.unstubAllGlobals();});
const mount=async()=>act(async()=>{root=create(<Fixture/>);});
describe('action timing follows committed feedback without owning work',()=>{
 it('collects nothing when disabled',async()=>{await mount();let token:ExperienceToken|null=null;await act(async()=>{token=api.begin();api.visible(token,'CONFIRMED');});await paint();expect(token).toBeNull();expect(teamExperience.snapshot().samples).toEqual([]);expect(frames).toEqual([]);expect(fetch).not.toHaveBeenCalled();});
 it('keeps the original tap across checking and waits for visible confirmation',async()=>{teamExperience.configure(true,'SYNTHETIC_MOBILE');await mount();let token:ExperienceToken|null=null;await act(async()=>{token=api.begin();api.visible(token,'UNCONFIRMED');});expect(teamExperience.snapshot().samples[0].outcome).toBe('PENDING');await paint();expect(teamExperience.snapshot().samples[0].outcome).toBe('UNCONFIRMED');await act(async()=>api.visible(token,'CONFIRMED'));expect(teamExperience.snapshot().samples[0].outcome).toBe('UNCONFIRMED');await paint();expect(teamExperience.snapshot().samples).toHaveLength(1);expect(teamExperience.snapshot().samples[0]).toMatchObject({outcome:'CONFIRMED',confirmation:'AFTER_CHECKING',flow:'BRIEF',metric:'SAVE'});expect(fetch).not.toHaveBeenCalled();});
 it('retains both independent actions when their feedback commits together',async()=>{teamExperience.configure(true);await mount();await act(async()=>{const first=api.begin(),second=api.begin();api.visible(first,'CONFIRMED');api.visible(second,'UNCONFIRMED');});await paint();expect(teamExperience.snapshot().samples.map(sample=>sample.outcome)).toEqual(['CONFIRMED','UNCONFIRMED']);});
 it('does not upgrade unavailable or reset-context evidence to a fresh confirmation',async()=>{teamExperience.configure(true);await mount();let token:ExperienceToken|null=null;await act(async()=>{token=api.begin('REOPEN');api.visible(token,'UNAVAILABLE');});await paint();await act(async()=>api.visible(token,'CONFIRMED'));await paint();expect(teamExperience.snapshot().samples[0].outcome).toBe('UNAVAILABLE');teamExperience.reset();teamExperience.configure(true);await act(async()=>api.visible(token,'CONFIRMED'));await paint();expect(teamExperience.snapshot().samples).toEqual([]);});
});
