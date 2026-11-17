import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const {nightDateLabel}=await import(new URL('../public/world-at-the-bar-history.mjs',import.meta.url).href);
const html=readFileSync('src/server/assets/world-at-the-bar.html','utf8');
const source=html.slice(html.indexOf('function renderNightWinners(){'),html.indexOf('function renderRibbon(){'));
function setup(){
 let replaces=0,flags=0;const board={children:[] as any[],replaceChildren(...nodes:any[]){this.children=nodes;replaces++}};
 const facts=[{date:'2026-11-12',status:'AVAILABLE',count:5,winners:[{code:'MX',name:'Mexico'},{code:'GB',name:'United Kingdom'}]},{date:'2026-11-11',status:'NO_ENTRIES',count:0,winners:[]},{date:'2026-11-10',status:'UNAVAILABLE',count:null,winners:[]}];
 const context=vm.createContext({snapshot:{viewer:{id:'authorized'}},history:{},nightKey:'',facts,nightDateLabel,$:()=>board,previousNightResults:(h:unknown)=>h?structuredClone(context.facts):context.facts.map((n:any)=>({...n,status:'UNAVAILABLE',count:null,winners:[]})),el:(tag:string,text?:string,className?:string)=>({tag,text,className,children:[] as any[],append(...n:any[]){this.children.push(...n)}}),flag:()=>{flags++;return{flag:true}}});vm.runInContext(source,context);
 return{context,board,render:()=>vm.runInContext('renderNightWinners()',context),replaces:()=>replaces,flags:()=>flags};
}
it('preserves the actual winner SVG nodes through unchanged refreshes instead of remounting external uses',()=>{const s=setup();s.render();const first=s.board.children;expect(first[0].children[0]).toMatchObject({text:'12 Nov 2026',dateTime:'2026-11-12'});for(let i=0;i<10;i++)s.render();expect(s.replaces()).toBe(1);expect(s.flags()).toBe(2);expect(s.board.children).toBe(first)});
it('updates counts, ties, dates, empty and unavailable facts while immediately clearing revoked access',()=>{const s=setup();s.render();s.context.facts[0].count=6;s.render();expect(s.replaces()).toBe(2);s.context.facts[0].winners.pop();s.render();expect(s.replaces()).toBe(3);s.context.facts[0].date='2026-11-13';s.render();expect(s.replaces()).toBe(4);s.context.snapshot=null;s.render();expect(JSON.stringify(s.board)).not.toContain('United Kingdom');expect(JSON.stringify(s.board)).not.toContain('Mexico');expect(JSON.stringify(s.board)).toContain('History unavailable');expect(s.replaces()).toBe(5);s.render();expect(s.replaces()).toBe(5)});
