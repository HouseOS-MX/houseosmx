import {checkLabels,type BriefRecord,type Stamp} from './event-board';

export type ExtraCheck = {
 id:string;
 label:string;
 added:Stamp;
 done?:Stamp;
 reopened?:Stamp;
};
export const eventCheckLimit=160;
export function hasPendingExtraChecks(record?:BriefRecord){
 return !!record?.extraChecks?.some(check=>!check.done);
}

type Change =
 | {error:string;status:400|409}
 | {checks:ExtraCheck[];audit:{op:'add'|'remove'|'tick';checkId:string;label:string;done:boolean}};

// Only the server supplies the ID and actor. Custom actions can never target
// a standard check, and client-supplied confirmation times are ignored.
export function changeEventCheck(record:BriefRecord,body:Record<string,unknown>,actor:Stamp,newId:()=>string):Change{
 const list=record.extraChecks??[];
 const {op,done}=body;
 const stamp={by:actor.by,at:actor.at,note:''};
 if(op==='add'){
  const label=typeof body.label==='string'?body.label.trim().replace(/\s+/g,' '):'';
  if(!label||label.length>eventCheckLimit)return {error:'Enter a check of up to '+eventCheckLimit+' characters.',status:400};
  const existing=[...Object.values(checkLabels),...list.map(row=>row.label)];
  if(existing.some(item=>item.toLowerCase()===label.toLowerCase()))return {error:'This check is already listed.',status:409};
  const id=newId();
  return {checks:[...list,{id,label,added:stamp}],audit:{op,checkId:id,label,done:false}};
 }
 if(op!=='remove'&&(op!=='tick'||typeof done!=='boolean'))return {error:'Invalid check update.',status:400};
 const check=list.find(item=>item.id===body.checkId);
 if(!check)return {error:'Check not found. Refresh and review the list.',status:409};
 const audit={checkId:check.id,label:check.label};
 if(op==='remove')return {checks:list.filter(item=>item!==check),audit:{...audit,op,done:!!check.done}};
 const updated=done?{...check,done:stamp}:{...check,done:undefined,reopened:stamp};
 return {checks:list.map(item=>item===check?updated:item),audit:{...audit,op,done:done===true}};
}
