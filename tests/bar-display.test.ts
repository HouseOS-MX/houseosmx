import {expect,it,vi,afterEach} from 'vitest';
import {manageDisplay,exchangeDisplay,displayAllowed,scoreboard} from '@/server/bar-display';
const store=vi.hoisted(()=>({revision:0,state:{}}));
vi.mock('@/server/house-store',()=>({
 getSharedDocumentRaw:async()=>({...store}),
 saveSharedDocument:async(_:string,state:object,revision:number)=>{
  if(store.revision!==revision)return {ok:false};
  store.revision++;store.state=state;return {ok:true};
 }
}));
vi.mock('@/server/world-at-bar',()=>({worldBarProperty:()=> 'synthetic',readWorldBar:async()=>({game:{counts:{MX:1},id:'private'},revision:1,asOf:'time',viewer:{name:'Operator'},closing:{deadline:'closing'},summary:{date:'today',pace:1,todayLeaders:{count:5,countries:['CA']}}})}));
afterEach(()=>vi.useRealTimers());
it('allows just one exchange, replaces and revokes tokens, and never saves plaintext',async()=>{
 const {code}=await manageDisplay('issue','Staff');
 expect(JSON.stringify(store.state)).not.toContain(code);
 const results=await Promise.allSettled([exchangeDisplay(code!),exchangeDisplay(code!)]);
 expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
 const token=(results.find(x=>x.status==='fulfilled') as PromiseFulfilledResult<string>).value;
 expect(await displayAllowed(token)).toBe(true);
 expect(JSON.stringify(store.state)).not.toContain(token);
 await expect(exchangeDisplay(code!)).rejects.toThrow();
 const second=await exchangeDisplay((await manageDisplay('issue','Staff')).code!);
 expect(await displayAllowed(token)).toBe(false);
 await manageDisplay('disconnect','Staff');
 expect(await displayAllowed(second)).toBe(false);
});
it('expires temporary codes after five minutes',async()=>{
 vi.useFakeTimers();const {code}=await manageDisplay('issue','Staff');
 vi.advanceTimersByTime(300001);await expect(exchangeDisplay(code!)).rejects.toThrow();
});
it('sends scores without staff details or game IDs',async()=>{
 expect(await scoreboard()).toEqual({counts:{MX:1},revision:1,deadline:'closing',asOf:'time',pace:1,date:'today',todayLeaders:{count:5,countries:['CA']}});
});
