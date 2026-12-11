import {it,expect,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import ChecklistBuilder from '@/app/tools/checklists/page';
const view=vi.hoisted(()=>({revision:0,status:'LOADING'}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({
 sync:view,state:{checklists:[{id:view.revision?'saved':'seed',title:'Desk template',items:[],status:'DRAFT'}]}
})}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/lib/use-template-draft',()=>({useTemplateDraft:(_scope:string,draft:unknown)=>({draft})}));
vi.mock('@/lib/use-staff-draft',()=>({useStaffDraft:(scope:string)=>({fields:scope==='checklist-item:saved'?{task:'Retained item'}:{}})}));
it('does not accept input under a seed checklist and reopens the saved template draft',()=>{
 const pending=renderToStaticMarkup(<ChecklistBuilder/>);
 expect(pending).not.toContain('name="task"');expect(pending).not.toContain('Desk template');
 view.revision=7;view.status='SYNCED';
 const ready=renderToStaticMarkup(<ChecklistBuilder/>);
 expect(ready).toContain('name="task"');expect(ready).toContain('Retained item');
 view.status='OFFLINE';
 expect(renderToStaticMarkup(<ChecklistBuilder/>)).toContain('Retained item');
});
