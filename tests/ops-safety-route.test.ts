import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({user:vi.fn(),profile:vi.fn(),alerts:vi.fn(),respond:vi.fn(),raise:vi.fn(),log:vi.fn(),cases:vi.fn(),timeline:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'test'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:m.user}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:m.profile,accessWithAssignment:m.profile}));
vi.mock('@/server/access-assignments',()=>({getUserAccessAssignment:async()=>null}));
vi.mock('@/server/ops-safety',()=>({activeAlerts:m.alerts,raiseAlert:m.raise,respond:m.respond,timeline:m.timeline,logResponse:m.log}));
vi.mock('@/server/guest-case-service',()=>({listGuestCases:m.cases}));
import {GET,POST} from '@/app/api/ops-safety/route';
const url='http://localhost/api/ops-safety';
const submit=(action:string)=>POST(new Request(url,{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({action,id:'a',caseId:'case',note:'Synthetic response',role:'Owner',displayName:'spoof'})}));
const user={id:'desk',displayName:'Synthetic',role:'Night Staff'};
beforeEach(()=>{
 vi.resetAllMocks();m.user.mockResolvedValue(user);
 m.profile.mockReturnValue({permissions:['GUEST_ISSUE_LOG'],properties:'ALL'});
 m.alerts.mockResolvedValue([{id:'a',caseId:'case',kind:'Safety'}]);
 m.cases.mockResolvedValue([{id:'case'}]);m.raise.mockResolvedValue({id:'a',caseId:'case'});
 m.respond.mockResolvedValue({id:'a'});m.log.mockResolvedValue([]);m.timeline.mockResolvedValue([]);
});
it('excludes signed-out, dedicated clock and wrong-property sessions',async()=>{
 m.user.mockResolvedValueOnce(null).mockResolvedValueOnce({role:'Time Clock'});
 expect((await GET(new Request(url))).status).toBe(401);
 expect((await submit('raise')).status).toBe(403);
 m.profile.mockReturnValue({permissions:'ALL',properties:['elsewhere']});
 expect((await GET(new Request(url))).status).toBe(403);
 expect((await submit('raise')).status).toBe(403);
 expect(m.raise).not.toHaveBeenCalled();
});
it('gives staff only the public status without granting access to history or management actions',async()=>{
 expect(await (await GET(new Request(url))).json()).toMatchObject({canManage:false,canView:false,alerts:[{kind:'Safety'}]});
 expect((await GET(new Request(url+'?caseId=case'))).status).toBe(403);
 expect(await (await submit('raise')).json()).toEqual({ok:true,alert:{id:'a'}});
 for(const action of ['ack','resolve','log'])expect((await submit(action)).status).toBe(403);
 expect(m.respond).not.toHaveBeenCalled();expect(m.log).not.toHaveBeenCalled();expect(m.cases).not.toHaveBeenCalled();
});
it('allows authorized case history and checks the case exists before appending a response',async()=>{
 m.profile.mockReturnValue({permissions:['GUEST_CASE_VIEW','GUEST_CONDUCT_REPORT'],properties:'ALL'});
 expect((await submit('log')).status).toBe(200);
 expect(m.log).toHaveBeenCalledWith(user,'case',expect.anything());
 m.cases.mockResolvedValue([]);
 expect((await submit('log')).status).toBe(404);
 expect(m.log).toHaveBeenCalledTimes(1);
});
it('requires a management role and effective permission, and takes the name from the session',async()=>{
 m.profile.mockReturnValue({permissions:'ALL',properties:'ALL'});
 expect((await submit('ack')).status).toBe(403);
 const actor={...user,role:'Operations Manager'};
 m.user.mockResolvedValue(actor);
 m.profile.mockReturnValueOnce({permissions:[],properties:'ALL'});
 expect((await submit('resolve')).status).toBe(403);
 expect((await submit('ack')).status).toBe(200);
 expect(m.respond).toHaveBeenCalledWith(actor,'a','ack','Synthetic response');
});
it('shows unavailable if the authoritative feed fails',async()=>{
 m.alerts.mockRejectedValue(new Error('private data'));
 const result=await GET(new Request(url));
 expect(result.status).toBe(503);expect(await result.text()).not.toContain('private data');
});
