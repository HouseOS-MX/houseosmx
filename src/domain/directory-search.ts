import type {MessageTemplate} from "./tools";

const plain=(text:string)=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/_/g," ");
export function directorySearch(query:string){
  const words=plain(query).trim().split(/\s+/).filter(Boolean);
  return (...fields:unknown[])=>{
    if(!words.length)return true;
    const haystack=plain(fields.flat().join(" "));
    return words.every(word=>haystack.includes(word));
  };
}

export function messageResults(rows:MessageTemplate[],selected:string,
  filters:{query:string;channel:string;language:string;status:string}){
  const matches=directorySearch(filters.query);
  const templates=rows.filter(m=>(filters.channel==="ALL"||m.channel===filters.channel)
    &&(filters.language==="ALL"||m.language===filters.language)
    &&(filters.status==="ALL"||m.status===filters.status)
    &&matches(m.title,m.trigger,m.category,m.body,m.audience,m.channel,m.language,m.status));
  return {templates,current:templates.find(m=>m.id===selected)??templates[0]};
}
