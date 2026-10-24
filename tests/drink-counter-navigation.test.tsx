import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile,type Position} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
const fixture=vi.hoisted(()=>({profile:null as AccessProfile|null,role:'Volunteer',pathname:'/operations/bar/drink-counter'}));
vi.mock('next/link',()=>({default:({children,prefetch,onMouseEnter,onFocus,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('next/navigation',()=>({usePathname:()=>fixture.pathname,useRouter:()=>({push:vi.fn(),prefetch:vi.fn()})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:fixture.profile,user:{id:'synthetic',displayName:'Synthetic Volunteer',role:fixture.role},logout:vi.fn()})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{role:fixture.role,rooms:{},tasks:[],guestCases:[]},sync:{status:'ISOLATED'},setRole:vi.fn()})}));
import {Shell} from '@/components/Shell';
import {MobileNavigation} from '@/components/MobileNavigation';
import {RouteAccessBoundary} from '@/components/RouteAccessBoundary';
import DrinkCounterPage from '@/app/operations/bar/drink-counter/page';
beforeEach(()=>{fixture.role='Volunteer';fixture.pathname='/operations/bar/drink-counter';fixture.profile={id:'fixture',label:'Synthetic Volunteer',mode:'ROLE',properties:['8335835769864192'],permissions:expandPermissionCompatibility(rolePermissions.Volunteer)}});
it.each(['Volunteer','Bar','Bar Manager','Owner'] as Position[])('%s retains desktop game entry and mobile destination outside the Counter',role=>{fixture.role=role;fixture.profile!.permissions=expandPermissionCompatibility(rolePermissions[role]);fixture.pathname='/tools/schedule';const shell=renderToStaticMarkup(<Shell><DrinkCounterPage/></Shell>),mobile=renderToStaticMarkup(<MobileNavigation/>);expect(shell).toContain('href="/operations/bar/drink-counter"');expect(shell).not.toContain('href="/operations/bar" class="active"');expect(shell).toContain('<aside class="sidebar">');expect(mobile).toContain('House OS mobile navigation');if(role==='Volunteer')expect(mobile).toContain('Drink Counter</span>');expect(shell).toContain('src="/api/bar/drink-counter/document"')});
it('Volunteer sees Schedule/Training and no broad Bar, guest, money or user link',()=>{fixture.pathname='/tools/schedule';const html=renderToStaticMarkup(<Shell><RouteAccessBoundary><DrinkCounterPage/></RouteAccessBoundary></Shell>);for(const route of ['/tools/schedule','/tools/training','/operations/bar/drink-counter'])expect(html).toContain(`href="${route}"`);for(const route of ['/operations/bar','/operations/inventory','/owner','/operations/money','/operations/guest-intelligence','/tools/users'])expect(html).not.toContain(`href="${route}"`)});
it('custom profile without the game grant has no link and a restricted direct route',()=>{fixture.profile!.permissions=['SCHEDULE_OWN_VIEW','TRAINING_ASSIGNED_VIEW'];const html=renderToStaticMarkup(<Shell><RouteAccessBoundary><DrinkCounterPage/></RouteAccessBoundary></Shell>);expect(html).not.toContain('href="/operations/bar/drink-counter"');expect(html).not.toContain('<iframe');expect(html).toContain('Access restricted');expect(html).toContain('<aside class="sidebar">')});
it('missing property authority hides the game and denies direct routes',()=>{fixture.profile!.properties=['other'];expect(renderToStaticMarkup(<MobileNavigation/>)).not.toContain('Drink Counter');expect(renderToStaticMarkup(<RouteAccessBoundary><DrinkCounterPage/></RouteAccessBoundary>)).not.toContain('<iframe')});

it.each(['Volunteer','Bar','Bar Manager','Owner'] as Position[])('%s gets the original protected iframe without sidebar or duplicate header on the exact counter route',role=>{
 fixture.role=role;fixture.profile!.permissions=expandPermissionCompatibility(rolePermissions[role]);
 const html=renderToStaticMarkup(<Shell><RouteAccessBoundary><DrinkCounterPage/></RouteAccessBoundary></Shell>);
 expect(html).toContain('class="app-shell drink-counter-shell"');expect(html).not.toContain('<aside');expect(html).not.toContain('class="topbar"');expect(html).not.toContain('drink-counter-title');expect(html.match(/<iframe /g)).toHaveLength(1);expect(html).toContain('src="/api/bar/drink-counter/document"');expect(html).toContain('Exit Counter');
});
it.each([['Volunteer','/tools/schedule'],['Bar','/operations/bar'],['Bar Manager','/operations/bar'],['Owner','/operations/bar']] as const)('%s exits to %s',(role,destination)=>{
 fixture.role=role;fixture.profile!.permissions=expandPermissionCompatibility(rolePermissions[role]);expect(renderToStaticMarkup(<DrinkCounterPage/>)).toContain(`href="${destination}" class="drink-counter-exit"`);
});
it('uses custom effective permissions rather than a role name for the exit',()=>{
 fixture.profile!.permissions=['BAR_GAME_VIEW','TRAINING_ASSIGNED_VIEW'];const html=renderToStaticMarkup(<DrinkCounterPage/>);expect(html).toContain('href="/tools/training" class="drink-counter-exit"');expect(html).not.toContain('href="/operations/bar"');
 fixture.profile!.permissions=['BAR_GAME_VIEW','BAR_VIEW','SCHEDULE_OWN_VIEW'];expect(renderToStaticMarkup(<DrinkCounterPage/>)).toContain('href="/operations/bar" class="drink-counter-exit"');
});
it('uses existing sign-out instead of a restricted page if no exit page is authorized',()=>{
 fixture.profile!.permissions=['BAR_GAME_VIEW'];const html=renderToStaticMarkup(<DrinkCounterPage/>);expect(html).toContain('<button type="button" class="drink-counter-exit">');expect(html).not.toContain('href=');
});
it.each(['/operations/bar','/operations/overview','/tools/schedule','/tools/training','/operations/bar/drink-counter/other'])('keeps the standard sidebar and header at %s',pathname=>{
 fixture.pathname=pathname;const html=renderToStaticMarkup(<Shell><div>Existing page</div></Shell>);expect(html).toContain('<aside class="sidebar">');expect(html).toContain('class="topbar"');expect(html).not.toContain('drink-counter-shell');
});
