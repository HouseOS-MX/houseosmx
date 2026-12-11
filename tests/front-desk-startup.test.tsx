import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {FrontDeskStartup,useFrontDeskMilestone,useFrontDeskStartup} from '@/lib/front-desk-startup';
import {useOverviewSource} from '@/lib/use-overview-source';

let root:ReactTestRenderer;
function Cards({inspection,condition}:{inspection:boolean;condition:boolean}){
 useFrontDeskMilestone('condition',condition);
 useFrontDeskMilestone('inspection',inspection);
 const {waiting}=useFrontDeskStartup();
 const source=useOverviewSource<{ok:true}>({key:'synthetic',url:'/synthetic',refreshMs:60000,deferred:waiting});
 return <span>{source.loading?'loading':source.state}</span>;
}
const screen=(inspection=false,condition=false,active=true)=><FrontDeskStartup active={active}><Cards inspection={inspection} condition={condition}/></FrontDeskStartup>;
beforeEach(()=>{
 vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval,clearInterval});
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true})));
});
afterEach(async()=>{await act(async()=>root.unmount());vi.useRealTimers();vi.unstubAllGlobals()});
it('holds lower priority reads only until both initial attempts settle, without restarting on refresh',async()=>{
 await act(async()=>{root=create(screen())});
 expect(root.root.findByType('span').children).toEqual(['loading']);
 await act(async()=>root.update(screen(true)));
 expect(fetch).not.toHaveBeenCalled();
 await act(async()=>root.update(screen(true,true)));
 expect(fetch).toHaveBeenCalledTimes(1);
 await act(async()=>root.update(screen()));
 await act(async()=>vi.advanceTimersByTimeAsync(60000));
 expect(fetch).toHaveBeenCalledTimes(2);
});
it('releases other cards after three seconds even if a primary request never resolves',async()=>{
 await act(async()=>{root=create(screen(false,true))});
 await act(async()=>vi.advanceTimersByTimeAsync(2999));expect(fetch).not.toHaveBeenCalled();
 await act(async()=>vi.advanceTimersByTimeAsync(1));expect(fetch).toHaveBeenCalledTimes(1);
});
it('starts immediately on other routes and cancels the pending timer when leaving',async()=>{
 await act(async()=>{root=create(screen())});
 await act(async()=>root.update(screen(false,false,false)));
 expect(fetch).toHaveBeenCalledTimes(1);
 await act(async()=>vi.advanceTimersByTimeAsync(3100));expect(fetch).toHaveBeenCalledTimes(1);
});

it.each(['condition','inspection'] as const)('starts other cards when the route-specific %s is ready',async priority=>{
 const view=(ready:boolean)=><FrontDeskStartup active priority={priority}>
  <Cards inspection={priority==='inspection'?ready:true} condition={priority==='condition'?ready:true}/>
 </FrontDeskStartup>;
 await act(async()=>{root=create(view(false))});
 expect(fetch).not.toHaveBeenCalled();
 await act(async()=>root.update(view(true)));
 expect(fetch).toHaveBeenCalledTimes(1);
 await act(async()=>root.update(view(false)));
 expect(fetch).toHaveBeenCalledTimes(1);
});
