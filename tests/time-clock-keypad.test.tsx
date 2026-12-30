import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import TimeClock from '@/components/TimeClock';

let screen:ReactTestRenderer;
const request=vi.fn();
const tap=async(name:string)=>act(async()=>{
 const button=screen.root.findAllByType('button').find(b=>b.children.join('')===name)!;
 expect(button.props.disabled).toBeFalsy();
 button.props.onClick();
});
const submit=async()=>{for(const label of ['0','7','Enter'])await tap(label)};
const read=()=>JSON.stringify(screen.toJSON());
const body=(index:number)=>JSON.parse(request.mock.calls[index][1].body);
beforeEach(async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',request.mockReset());
 await act(async()=>{screen=create(<TimeClock logout={async()=>{}}/>)});
});
afterEach(async()=>{await act(async()=>screen.unmount());vi.unstubAllGlobals()});

it('reuses the request after a lost response, clears the keypad, then sends a new punch on departure',async()=>{
 request.mockRejectedValueOnce(Error('lost')).mockResolvedValueOnce(Response.json({action:'in',duplicate:true,arrival:'07:59'}));
 await submit();
 expect(body(0)).toEqual(body(1));
 expect(body(0)).toMatchObject({code:'07',mode:'punch'});
 expect(read()).toContain('Already clocked in at 07:59');
 expect(read()).toContain('0 digits entered');
 request.mockResolvedValueOnce(Response.json({action:'out',duplicate:false,departure:'16:09'}));
 await submit();
 expect(body(2).requestId).not.toBe(body(0).requestId);
 expect(read()).toContain('Clocked out at 16:09');
 expect(read()).not.toContain('Auto clock-out');
});

it('asks which shift only when needed and reuses that same request for the choice',async()=>{
 request.mockResolvedValueOnce(Response.json({choice:{inStart:'07:00',outEnd:'06:00'}},{status:409}));
 await submit();
 expect(read()).toContain('Which shift?');
 expect(request).toHaveBeenCalledTimes(1);
 request.mockResolvedValueOnce(Response.json({action:'out',duplicate:false,departure:'06:12'}));
 await tap('Clock out · shift ending 06:00');
 expect(body(1)).toEqual({...body(0),direction:'out'});
 expect(read()).toContain('Clocked out at 06:12');
 expect(read()).not.toContain('Which shift?');
});

it('never shows success from an unconfirmed or stale receipt',async()=>{
 request.mockResolvedValueOnce(Response.json({duplicate:false,arrival:'07:50',end:'16:00'}));
 await submit();
 expect(read()).toContain('Punch unconfirmed');
 expect(read()).not.toContain('Clocked in at');
});

it('offers only an explicit next clock-in for back-to-back shifts after an immediate repeat',async()=>{
 const prompt=()=>Response.json({choice:{inStart:'14:00',outEnd:'14:00',alreadyOut:'14:00'}},{status:409});
 request.mockResolvedValueOnce(prompt());
 await submit();
 expect(read()).toContain('Already clocked out at 14:00');
 expect(read()).not.toContain('Clock out · shift ending');
 await tap('Cancel');
 expect(request).toHaveBeenCalledTimes(1);
 expect(read()).toContain('0 digits entered');
 request.mockResolvedValueOnce(prompt()).mockResolvedValueOnce(Response.json({action:'in',duplicate:false,arrival:'14:00'}));
 await submit();
 await tap('Clock in · shift starting 14:00');
 expect(body(2)).toEqual({...body(1),direction:'in'});
 expect(read()).toContain('Clocked in at 14:00');
});

it.each(['request ID','timeout','both'])('can punch and retry when browser helpers are missing · %s',async missing=>{
 if(missing!=='timeout')vi.stubGlobal('crypto',{getRandomValues:crypto.getRandomValues.bind(crypto)});
 if(missing!=='request ID')vi.stubGlobal('AbortSignal',class extends AbortSignal{static timeout=undefined as never});
 request.mockRejectedValueOnce(Error('lost receipt')).mockResolvedValueOnce(Response.json({action:'in',duplicate:true,arrival:'07:59'}));
 await submit();
 expect(request).toHaveBeenCalledTimes(2);
 expect(body(0).requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
 expect(body(0)).toEqual(body(1));
 expect(request.mock.calls[1][1].signal).not.toBe(request.mock.calls[0][1].signal);
 expect(read()).toContain('Already clocked in at 07:59');
 request.mockResolvedValueOnce(Response.json({action:'out',duplicate:false,departure:'16:02'}));
 await submit();
 expect(body(2).requestId).not.toBe(body(0).requestId);
 expect(read()).toContain('Clocked out at 16:02');
});

it('never sends a punch without a secure request ID',async()=>{
 vi.stubGlobal('crypto',{});
 await submit();
 expect(request).not.toHaveBeenCalled();
 expect(read()).toContain('Punch not sent');
 expect(read()).toContain('0 digits entered');
});

it('keeps each 12 second deadline through receipt parsing and never guesses success',async()=>{
 vi.useFakeTimers();
 try{
  request.mockImplementation((_path:string,{signal}:{signal:AbortSignal})=>Promise.resolve({
   json:()=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))))
  }));
  await submit();
  await act(async()=>{await vi.advanceTimersByTimeAsync(11999)});
  expect(request).toHaveBeenCalledTimes(1);
  await act(async()=>{await vi.advanceTimersByTimeAsync(1)});
  expect(request).toHaveBeenCalledTimes(2);
  expect(body(0)).toEqual(body(1));
  expect(request.mock.calls[1][1].signal.aborted).toBe(false);
  await act(async()=>{await vi.advanceTimersByTimeAsync(12000)});
  expect(request).toHaveBeenCalledTimes(2);
  expect(read()).toContain('Punch unconfirmed');
  expect(read()).toContain('0 digits entered');
 }finally{vi.useRealTimers();}
});
