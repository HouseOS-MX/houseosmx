import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,expect,it,vi} from 'vitest';
import {SharedInfrastructureBridge} from '@/components/SharedInfrastructureBridge';
const mocks=vi.hoisted(()=>({house:{status:'SYNCED',revision:2,message:''},tools:{status:'SYNCED',revision:3,message:''}}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{displayName:'Synthetic reader'},profile:null,logout:vi.fn()})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({sync:mocks.house})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({sync:mocks.tools})}));
beforeEach(()=>{mocks.house={status:'SYNCED',revision:2,message:''};mocks.tools={status:'SYNCED',revision:3,message:''}});
it.each([
 ['house','Changes were not saved: rejected. Showing saved shared state.'],
 ['house','Save outcome is unconfirmed: conflict. Compare saved state before retrying.'],
 ['house','House save is unconfirmed. Refresh saved shared state before retrying; no automatic retry was made.'],
 ['tools','Tools save is unconfirmed. Refresh saved shared state before retrying; no automatic retry was made.'],
] as const)('keeps the %s rejected or unconfirmed save visible separately from synchronization', (scope,message)=>{
 mocks[scope].message=message;const html=renderToStaticMarkup(<SharedInfrastructureBridge/>);
 expect(html).toContain('role="alert"');expect(html).toContain(message);expect(html).toContain('HOUSE SHARED');expect(html).toContain('TOOLS SHARED');
});
it('does not invent save feedback from an ordinary successful synchronization',()=>{
 expect(renderToStaticMarkup(<SharedInfrastructureBridge/>)).not.toContain('role="alert"');
});
