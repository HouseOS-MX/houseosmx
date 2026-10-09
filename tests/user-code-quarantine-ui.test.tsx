import {describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {PeopleAccessCodeRelease} from '@/components/PeopleAccessCodeRelease';
import {PeopleIdentityReconciliation} from '@/components/PeopleIdentityReconciliation';

const render=(patch:Partial<Parameters<typeof PeopleAccessCodeRelease>[0]>={})=>renderToStaticMarkup(<PeopleAccessCodeRelease currentCode="" lastCode="35" pending certified inactive canRelease busy={false} onRelease={vi.fn()} {...patch}/>);
describe('operator quarantine / completion rendering',()=>{
 it.each(['','35'])('pending current code %j never looks released and retains completion',currentCode=>{const html=render({currentCode});expect(html).toContain('RELEASE INCOMPLETE');expect(html).toContain('RECONCILIATION REQUIRED');expect(html).toContain('code is quarantined');expect(html).toContain('Complete release for USER 35');expect(html).not.toContain('CODE RELEASED FOR REUSE');});
 it('completed finalization displays released and removes the completion action',()=>{const html=render({pending:false});expect(html).toContain('CODE RELEASED FOR REUSE');expect(html).not.toContain('<button');expect(html).not.toContain('RELEASE INCOMPLETE');});
 it('prior certification while Auth holds the code is not released',()=>{const html=render({pending:false,currentCode:'35'});expect(html).not.toContain('CODE RELEASED FOR REUSE');expect(html).toContain('RELEASE USER 35 FOR REUSE');});
 it('another authorized view sees quarantine without being granted a release action',()=>{const html=render({canRelease:false});expect(html).toContain('RELEASE INCOMPLETE');expect(html).not.toContain('<button');});
 it('reconciliation directory preserves the same pending truth and explicit binding',()=>{const html=renderToStaticMarkup(<PeopleIdentityReconciliation pendingUserCodeReleases={['35']} people={[{id:'A',name:'Synthetic A',userCode:'35',authUserId:'auth-A',active:false,primaryFunction:'Front Desk',functions:['Front Desk'],phone:''}]} logins={[{user:{id:'auth-A',displayName:'Synthetic A',userCode:'',active:false},person:{id:'A',operational:true}}]} loaded canBind busy={false} onBind={vi.fn()}/>);expect(html).toContain('RELEASE INCOMPLETE');expect(html).toContain('code is quarantined');expect(html).not.toContain('Code mismatch');});
});
