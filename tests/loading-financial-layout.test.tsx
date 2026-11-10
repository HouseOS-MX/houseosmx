import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import OverviewPage from '@/app/operations/overview/page';
import {OverviewFinancialPulses} from '@/components/OverviewFinancialPulses';
import {emptyOverviewSource} from '@/domain/overview-source-result';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import financialStyles from '@/components/OverviewFinancialPulses.module.css';
import overviewStyles from '@/app/operations/overview/overview.module.css';

const session=vi.hoisted(()=>({user:{id:'isolated-owner',role:'Owner',active:true},profile:{permissions:'ALL',properties:['8335835769864192']},verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:'2026-11-09',exceptions:[],eventPreflight:{},guestCases:[],roomControls:{}}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{maintenanceTickets:[],calendarEvents:[],eventPlans:[],scheduleAssignments:[],scheduleStatus:'PUBLISHED'}})}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=>React.createElement('a',props,children)}));
vi.mock('next/navigation',()=>({useRouter:()=>({push:vi.fn()}),usePathname:()=>'/operations/overview'}));
let view:ReactTestRenderer|undefined,release:(response:Response)=>void,calls:string[];
beforeEach(()=>{clearClientSecurity();establishClientSecurity(session.user as any,session.profile as any);calls=[];vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{location:{origin:'http://house.test'},setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},addEventListener:()=>{},removeEventListener:()=>{}});const held=new Promise<Response>(resolve=>release=resolve);vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>{const url=String(input);calls.push(url);return url.includes('/staff-overview')?held:Response.json({ok:false,error:'Isolated unavailable source'},{status:503});}));});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.unstubAllGlobals();});
const saved=()=>Response.json(overviewOperationalFixture({date:'2026-11-09',asOf:new Date().toISOString()}));
const barReads=()=>calls.filter(url=>url.startsWith('/api/integrations/parrot/today')).length;

describe('financial layout while the operational envelope is pending',()=>{
 it('fills every authorized card slot in place without replacing its outer element',async()=>{await act(async()=>{view=create(<OverviewPage/>)});const before=view!.root.findAll(node=>node.type==='div'&&Boolean(node.props['data-overview-slot']));expect(before.length).toBeGreaterThan(12);const ids=before.map(node=>node.props['data-overview-slot']);expect(new Set(ids).size).toBe(ids.length);await act(async()=>release(saved()));const after=view!.root.findAll(node=>node.type==='div'&&Boolean(node.props['data-overview-slot']));expect(after.map(node=>node.props['data-overview-slot'])).toEqual(ids);for(let i=0;i<before.length;i++)expect(after[i]).toBe(before[i]);});
 it('keeps Money inside Today and compact revenue inside its normal dark card while operations loads',async()=>{await act(async()=>{view=create(<OverviewPage/>)});const today=view!.root.findByProps({'data-overview-section':'today'});let parent=today.parent;while(parent&&parent.type!=='section')parent=parent.parent;expect(parent?.props.className).toContain('card');expect(parent?.findAllByType('h3').map(node=>node.children.join(''))).toContain('Today');expect(view!.root.findAllByType('section').find(node=>String(node.props.className).includes(overviewStyles.houseState))?.props.className).toContain(overviewStyles.houseState);expect(JSON.stringify(view!.toJSON())).toContain('Money collected');await act(async()=>release(saved()));expect(view!.root.findAllByProps({'data-overview-section':'today'})).toHaveLength(1);});
 it('does not restart an already-settled financial reader when the operational response arrives',async()=>{await act(async()=>{view=create(<OverviewPage/>)});const before=barReads();expect(before).toBe(1);await act(async()=>release(saved()));expect(barReads()).toBe(before);});
 it.each([null,'FAILED'] as const)('gives initial %s financial cards the same full-width grid slot as loaded cards',attempt=>{const source={...emptyOverviewSource<any>(),latestAttempt:attempt,error:attempt?'Source unavailable':''};const html=renderToStaticMarkup(<OverviewFinancialPulses data={null} error={source.error} source={source} bedSource={source} barSource={source} attention={[]}/>);const cards=[...html.matchAll(/<section class="([^"]+)"[^>]*>/g)].map(match=>match[1]);expect(cards.filter(className=>className.includes(financialStyles.pulseCard))).toHaveLength(2);if(attempt)expect(html).not.toContain('aria-busy="true"');});
});
