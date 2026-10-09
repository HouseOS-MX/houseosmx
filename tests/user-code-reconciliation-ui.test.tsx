import {describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {PeopleIdentityReconciliation} from '@/components/PeopleIdentityReconciliation';
const person=(id:string,active:boolean,authUserId?:string,userCode?:string)=>({id,name:`Synthetic ${id}`,active,authUserId,userCode,primaryFunction:'Front Desk' as const,functions:['Front Desk' as const],phone:''});
const render=(people:any[],logins:any[])=>renderToStaticMarkup(<PeopleIdentityReconciliation people={people} logins={logins} loaded canBind busy={false} onBind={vi.fn()}/>);
describe('released identity reconciliation presentation',()=>{
 it('released inactive Auth remains a suspended bound identity, not a missing/mismatched code',()=>{const html=render([person('A',false,'auth-A','35')],[{user:{id:'auth-A',displayName:'Synthetic A',userCode:'',active:false},person:{id:'A',operational:true}}]);expect(html).toContain('NO CURRENT ACCESS CODE');expect(html).toContain('Last code 35');expect(html).toContain('Suspended');expect(html).not.toContain('Code mismatch');expect(html).not.toContain('User —');expect(html).not.toContain('binding is not usable');});
 it('duplicate historical A/current B code snapshots are compatible',()=>{const html=render([person('A',false,'auth-A','35'),person('B',true,'auth-B','35')],[{user:{id:'auth-A',displayName:'Synthetic A',userCode:'',active:false},person:{id:'A',operational:true}},{user:{id:'auth-B',displayName:'Synthetic B',userCode:'35',active:true},person:{id:'B',operational:true}}]);expect(html).not.toContain('Code mismatch');expect(html).toContain('0 UNBOUND LOGINS');});
 it('an actual non-null conflicting current code still demands reconciliation',()=>{const html=render([person('A',false,'auth-A','35')],[{user:{id:'auth-A',displayName:'Synthetic A',userCode:'36',active:false},person:null}]);expect(html).toContain('Code mismatch');});
 it('new Person has no manufactured current code',()=>{const html=render([person('New',true)],[]);expect(html).toContain('No access code assigned');expect(html).not.toContain('User —');});
});
