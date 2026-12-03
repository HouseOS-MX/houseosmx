import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,expect,it,vi} from 'vitest';

vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:'2026-12-03'}})}));
import FrontDeskClosingCapture from '@/components/FrontDeskClosingCapture';

let view:ReactTestRenderer|undefined;
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join('');

it('retained Closing component keeps source failure unavailable, not connecting or ready, through remount',async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const request=vi.fn(async()=>Response.json({ok:false,code:'CLOUDBEDS_RATE_LIMITED',error:'Synthetic source rate-limited; no closing accepted.'},{status:503}));vi.stubGlobal('fetch',request);
 for(let reopen=0;reopen<2;reopen++){
  await act(async()=>{view=create(<FrontDeskClosingCapture/>);});
  const closing=view!.root.findByProps({'aria-label':'Front Desk closing reconciliation'}),output=text(closing);
  expect(output).toContain('Synthetic source rate-limited');expect(output).toContain('UNAVAILABLE');expect(output).not.toContain('CONNECTING');expect(output).not.toContain('READY TO SUBMIT');
  expect(closing.findAllByType('button').find(button=>text(button)==='Submit closing')!.props.disabled).toBe(true);
  const cardField=closing.findAllByType('label').find(label=>text(label).includes('Cloudbeds card payments · source truth'))!;expect(cardField.findByType('input').props.value).toBe('');
  await act(async()=>view!.unmount());view=undefined;
 }
 expect(request).toHaveBeenCalledTimes(2);for(const [url,options]of request.mock.calls as unknown as [string,RequestInit][]) {expect(url).toBe('/api/front-desk/closing');expect(options).toEqual({cache:'no-store'});}
});
