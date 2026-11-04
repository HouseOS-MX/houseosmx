import {beforeEach,describe,expect,it,vi} from 'vitest';
const source=vi.hoisted(()=>({document:vi.fn(),requirements:vi.fn(),history:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:source.document}));
vi.mock('@/server/requirement-engine',()=>({getRequirementQueue:source.requirements}));
vi.mock('@/server/binding-store',()=>({listOperationalEvents:source.history}));
import {getEventCommand} from '@/server/event-command';
beforeEach(()=>{vi.resetAllMocks();source.document.mockResolvedValue({state:{calendarEvents:[{id:'event',title:'Saved event'}],eventPlans:[{eventId:'event',status:'PUBLISHED',intention:'Saved plan'}]}});source.history.mockResolvedValue([])});
describe('Event Command independent source availability',()=>{
 it('does not borrow another same-title Event plan or a source Special Date debrief',async()=>{
  source.document.mockResolvedValue({revision:14,state:{calendarEvents:[{id:'target',title:'Local party',type:'EVENT'},{id:'source',title:'Local party',type:'SPECIAL_DATE'}],eventPlans:[{id:'source-plan',eventId:'source',status:'PUBLISHED',intention:'Source preparation',debrief:{worked:'Source history'}}]}});
  source.requirements.mockResolvedValue([]);
  expect(await getEventCommand('target')).toMatchObject({event:{id:'target'},plan:null,planPublished:false});
  expect(await getEventCommand('source')).toMatchObject({plan:{id:'source-plan',eventId:'source',debrief:{worked:'Source history'}}});
 });
 it('retains canonical plan without inventing zero requirements when that source fails',async()=>{source.requirements.mockRejectedValue(new Error('Provider unavailable'));const result=await getEventCommand('event');expect(result?.plan?.intention).toBe('Saved plan');expect(result).toMatchObject({requirementsState:'UNAVAILABLE',requirements:null,requirementCounts:null,planPublished:true})});
 it('retains successful empty and populated requirement truth',async()=>{source.requirements.mockResolvedValue([]);expect(await getEventCommand('event')).toMatchObject({requirementsState:'AVAILABLE',requirements:[],requirementCounts:{open:0}});source.requirements.mockResolvedValue([{eventId:'event',priority:'HIGH',status:'OPEN'},{eventId:'another',priority:'CRITICAL',status:'OPEN'}]);expect(await getEventCommand('event')).toMatchObject({requirementsState:'AVAILABLE',requirementCounts:{open:1,high:1,critical:0}})});
 it('does not hide a failed canonical document read',async()=>{source.document.mockRejectedValue(new Error('Storage unavailable'));await expect(getEventCommand('event')).rejects.toThrow('Storage unavailable');expect(source.requirements).not.toHaveBeenCalled()});
 it('does not invent a missing event or hide failed history',async()=>{expect(await getEventCommand('missing')).toBeNull();expect(source.requirements).not.toHaveBeenCalled();source.requirements.mockResolvedValue([]);source.history.mockRejectedValue(new Error('History unavailable'));await expect(getEventCommand('event')).rejects.toThrow('History unavailable')});
});
