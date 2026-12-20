import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {latestPublished,standardChange,trainingVideo} from '@/domain/training-library';
import type {ToolsState} from '@/domain/tools';
import {assignTraining} from '@/server/training-library';
import {inspectMaterial} from '@/server/training-material';
import {createUser,createSession,readTrainingDocument} from '@/server/house-store';
import {setUserAccessAssignment} from '@/server/access-assignments';
import {saveSharedDocument as seed} from '@/server/house-db';
import {GET,POST} from '@/app/api/training/route';
const session=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:session.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
const standard={id:'s',area:'Front Desk',title:'Arrivals',version:1,intent:'Readiness',criteria:['Check the bed']};
const property='8335835769864192',url='http://localhost/api/training';
let owner='',trainee='';
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 const root=mkdtempSync(join(tmpdir(),'houseos-training-'));
 vi.stubEnv('HOUSEOS_DB_PATH',join(root,'training.sqlite'));vi.stubEnv('HOUSEOS_EVIDENCE_PATH',root);
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 const admin=await createUser('Synthetic Owner','Owner','4826','01'),staff=await createUser('Synthetic Volunteer','Volunteer','4826','72');
 for(const user of [admin,staff])await setUserAccessAssignment(user.id,{permissions:'ROLE_DEFAULT',properties:[property]},'Synthetic setup');
 owner=(await createSession(admin.id)).token;trainee=(await createSession(staff.id)).token;
 const people=[{id:'p',authUserId:staff.id,userCode:staff.userCode,name:staff.displayName,primaryFunction:'Bar',functions:['Bar'],active:true}];
 expect(seed('tools',{people,trainingPrograms:[],trainingProgress:[],standards:[{...standard,status:'PUBLISHED'},{...standard,id:'draft',status:'DRAFT'}]},0,'Fixture').ok).toBe(true);
});
afterAll(()=>vi.unstubAllEnvs());
function save(revision:number,id:string,program:unknown,file?:File){
 const data=new FormData();data.set('revision',String(revision));data.set('id',id);
 if(program)data.set('program',JSON.stringify(program));
 else{data.set('action','assign');data.set('person','p');data.set('due','2027-01-03')}
 if(file)data.set('file0',file);
 return POST(new Request(url,{method:'POST',headers:{'x-house-training':'1'},body:data}));
}
const read=async()=> (await readTrainingDocument())!.state as ToolsState;
it('links only published standards and preserves prior assignments and file access across versions',async()=>{
 session.token=owner;
 const list=()=>GET(new Request(url+'?standards=1'));
 expect(await (await list()).json()).toEqual({standards:[standard]});
 const lesson={title:'Check',outcome:'Safe arrivals',content:['Step one'],standardId:'s'};
 const draft={title:'Welcome',audience:'Reception',status:'DRAFT',modules:[lesson]};
 const created=await save(1,'',draft,new File(['%PDF-1.6 test'],'Steps.pdf'));
 expect(await created.json()).toMatchObject({ok:true,revision:2});
 const v=(await read()).trainingPrograms[0],m=v.modules[0];
 expect(m.standard).toEqual(standard);
 const file=()=>GET(new Request(url+'?program='+v.id+'&module='+m.id+'&file='+m.materials![0].id));
 expect((await save(1,v.id,draft)).status).toBe(409);
 expect((await save(2,v.id,null)).status).toBe(400);
 const publish={...draft,status:'PUBLISHED',modules:[{...m,...lesson,content:['Edited']}]};
 expect((await save(2,v.id,publish)).status).toBe(200);
 session.token=trainee;
 expect((await list()).status).toBe(403);
 expect((await file()).status).toBe(403);
 expect((await save(3,v.id,publish)).status).toBe(403);
 expect((await save(3,v.id,null)).status).toBe(403);
 session.token=owner;expect((await save(3,v.id,null)).status).toBe(200);
 const previous=await read();
 expect(previous.trainingProgress[0].dueDate).toBe('2027-01-03');
 expect(()=>assignTraining(previous,v.id,'p','')).toThrow(/already assigned/);
 expect((await save(4,v.id,{...publish,title:'Updated'})).status).toBe(200);
 const current=await read();
 expect(current.trainingPrograms).toHaveLength(2);expect(current.trainingPrograms[1]).toEqual(previous.trainingPrograms[0]);
 expect(current.trainingProgress).toEqual(previous.trainingProgress);
 expect(current.trainingPrograms.filter(p=>latestPublished(current.trainingPrograms,p)).map(p=>p.version)).toEqual([2]);
 expect(()=>assignTraining(current,v.id,'p','')).toThrow(/current published/);
 expect((await save(5,current.trainingPrograms[0].id,null)).status).toBe(200);
 expect((await read()).trainingProgress).toHaveLength(2);
 session.token=trainee;expect(await (await file()).text()).toBe('%PDF-1.6 test');
 session.token='';expect((await file()).ok).toBe(false);
});
it('flags changed, removed and superseded standards without modifying the original',()=>{
 expect(standardChange(standard,[standard])).toBe('');
 expect(standardChange(standard,[{...standard,intent:'New'}])).toMatch(/changed/);
 expect(standardChange(standard,[])).toMatch(/no longer/);
 expect(standardChange(standard,[standard,{...standard,id:'b',version:2}])).toMatch(/v2/);
});
it('limits links to secure URLs and embeds known providers',()=>{
 expect(trainingVideo('javascript:alert(1)')).toBeNull();
 expect(trainingVideo('https://youtu.be/12345678901')).toBe('https://www.youtube-nocookie.com/embed/12345678901');
 expect(trainingVideo('https://vimeo.com/123')).toBe('https://player.vimeo.com/video/123');
});
it('rejects mismatched and oversized files',async()=>{
 await expect(inspectMaterial(new File(['wrong'],'Lesson.pdf'))).rejects.toThrow(/matches/);
 await expect(inspectMaterial(new File([new Uint8Array(4000001)],'Lesson.docx'))).rejects.toThrow(/4 MB/);
});
