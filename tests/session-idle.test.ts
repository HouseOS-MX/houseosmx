import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {IDLE_HEADER,IDLE_LIMIT_MS,monitorIdleSession} from '@/lib/session-idle';
import {sessionScope} from '@/server/session-scope';
import {POST} from '@/app/api/auth/logout/route';

const destroySession=vi.hoisted(()=>vi.fn());
vi.mock('@/server/house-store',()=>({destroySession}));
const listeners=new Map<string,(event?:unknown)=>void>();
const warn=vi.fn(),expire=vi.fn();
const memory=new Map<string,string>();
const start=()=>monitorIdleSession('session',warn,expire);
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-28T15:00:00Z'));
 const target={addEventListener:(type:string,cb:()=>void)=>listeners.set(type,cb),removeEventListener:(type:string)=>listeners.delete(type)};
 vi.stubGlobal('document',target);
 vi.stubGlobal('window',{...target,localStorage:{getItem:(key:string)=>memory.get(key),setItem:(key:string,value:string)=>memory.set(key,value)}});
});
afterEach(()=>{listeners.clear();memory.clear();vi.clearAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});

describe('House OS idle deadline',()=>{
 it('warns at 119 minutes and expires at 120 despite focus, visibility or programmatic input',()=>{
  start();
  vi.advanceTimersByTime(118*60_000);
  for(const name of ['focus','visibilitychange','pageshow','input'])listeners.get(name)!({isTrusted:false});
  expect(warn).not.toHaveBeenCalled();
  vi.advanceTimersByTime(60_000);expect(warn).toHaveBeenLastCalledWith(60);
  vi.advanceTimersByTime(59_999);expect(expire).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);expect(expire).toHaveBeenCalledOnce();expect(listeners.size).toBe(0);
 });
 it('extends from staff interaction and explicit stay, never from a stray tap on the warning',()=>{
  const monitor=start();
  vi.advanceTimersByTime(60*60_000);listeners.get('pointerdown')!({isTrusted:true});
  vi.advanceTimersByTime(IDLE_LIMIT_MS-20_000);
  listeners.get('touchstart')!({isTrusted:true});
  expect(warn).toHaveBeenLastCalledWith(20);
  monitor.stay();expect(warn).toHaveBeenLastCalledWith(null);
  vi.advanceTimersByTime(IDLE_LIMIT_MS-1);expect(expire).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);expect(expire).toHaveBeenCalledOnce();
 });
 it('honors newer activity from another tab across sleep and reload',()=>{
  const monitor=start();
  const key='houseos:activity:session';
  vi.setSystemTime(Date.now()+IDLE_LIMIT_MS-1);
  memory.set(key,String(Date.now()));
  vi.setSystemTime(Date.now()+10_000);
  listeners.get('pageshow')!();expect(expire).not.toHaveBeenCalled();
  monitor.stop();vi.setSystemTime(Date.now()+IDLE_LIMIT_MS);start();
  expect(expire).toHaveBeenCalledOnce();
 });
 it('cannot revive an expired session with the first wake-up tap',()=>{
  start();
  vi.setSystemTime(Date.now()+IDLE_LIMIT_MS);
  const event={isTrusted:true,preventDefault:vi.fn(),stopImmediatePropagation:vi.fn()};
  listeners.get('pointerdown')!(event);
  expect(event.stopImmediatePropagation).toHaveBeenCalled();expect(expire).toHaveBeenCalledOnce();
 });
 it('does not expire a replacement login even for a sleeping tab retry',async()=>{
  const request=(scope:string)=>new Request('https://house.test/api/auth/logout',{method:'POST',headers:{cookie:'houseos_session=new',[IDLE_HEADER]:scope}});
  const ignored=await POST(request(sessionScope('previous')));
  expect(await ignored.json()).toMatchObject({sessionChanged:true});
  expect(ignored.headers.has('set-cookie')).toBe(false);expect(destroySession).not.toHaveBeenCalled();
  const result=await POST(request(sessionScope('new')));
  expect(result.headers.get('set-cookie')).toContain('Max-Age=0');expect(destroySession).toHaveBeenCalledWith('new');
 });
});
