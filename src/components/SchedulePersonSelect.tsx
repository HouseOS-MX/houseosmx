"use client";

import type {RosterPerson} from "@/domain/tools";
import {useEffect,useState} from 'react';

function housekeepingRole(person:Pick<RosterPerson,"primaryFunction"|"functions">) {
  const has=(role:"Cleaning"|"Night")=>person.primaryFunction===role || person.functions?.includes(role);
  if (has("Cleaning")) return "Cleaning";
  if (has("Night")) return "Night";
  return null;
}


type Props={
  people:RosterPerson[];
  value:string;
  currentName?:string;
  label:string;
  ariaLabel:string;
  disabled:boolean;
  autoFocus?:boolean;
  showStaffType?:boolean;
  housekeeping?:boolean;
  reasonFor:(person:RosterPerson)=>string|null|undefined;
  onChange:(personId:string)=>void;
};

/** Selection uses the existing eligibility checks; saved assignments stay visible. */
export function SchedulePersonSelect({people,value,currentName,label,ariaLabel,disabled,autoFocus,showStaffType,housekeeping=false,reasonFor,onChange}:Props){
  const [nightFor,setNightFor]=useState<string|null>(null);
  const includeNight=nightFor===ariaLabel;
  const [attempt,setAttempt]=useState<{context:string;personId:string}|null>(null);
  useEffect(()=>{if(attempt&&(attempt.context!==ariaLabel||attempt.personId===value))setAttempt(null)},[attempt,ariaLabel,value]);
  const pending=attempt?.context===ariaLabel&&attempt.personId!==value?attempt:null,selected=pending?.personId??value;
  const choices=people.map(person=>{
    const role=housekeeping?housekeepingRole(person):null;
    const reason=!person.active?"Inactive":housekeeping&&!role?"No Housekeeping work profile":reasonFor(person);
    return {person,role,reason};
  });
  const nightAvailable=housekeeping&&choices.some(c=>c.role==="Night"&&!c.reason);
  const visible=choices.filter(c=>c.role!=="Night"||includeNight||c.person.id===selected);
  const eligible=visible.filter(choice=>!choice.reason).sort((a,b)=>a.person.name.localeCompare(b.person.name));
  const excluded=visible.filter(choice=>choice.reason&&(!housekeeping||choice.role)).sort((a,b)=>a.person.name.localeCompare(b.person.name));
  const current=choices.find(choice=>choice.person.id===selected);
  const retained=Boolean(selected&&(!current||current.reason));
  return <div className="schedule-person-choice">
    <label>{label}<select autoFocus={autoFocus} aria-label={ariaLabel} value={selected} disabled={disabled} onChange={event=>{
      if(!disabled&&eligible.some(choice=>choice.person.id===event.target.value)){setAttempt({context:ariaLabel,personId:event.target.value});onChange(event.target.value);}
    }}>
      <option value="" disabled>Choose eligible person</option>
      {retained&&<option value={selected} disabled>{(pending?current?.person.name||currentName:currentName||current?.person.name)||"Saved person"} · {pending?'unconfirmed selection':'current assignment'} · {current?.reason||"Person record unavailable"}</option>}
      {eligible.map(({person})=><option key={person.id} value={person.id} disabled={false}>{person.name}{showStaffType?` · ${person.staffType?person.staffType.toLowerCase():"type not classified"}`:""}</option>)}
    </select></label>
    {nightAvailable&&<label><input type="checkbox" checked={includeNight} disabled={disabled}
      onChange={event=>setNightFor(event.target.checked?ariaLabel:null)}/> Include Night cover</label>}
    {pending&&<p role="status">Selection not confirmed saved. The saved assignment stays unchanged until matching readback.</p>}
    {!eligible.length&&<p role="status">No eligible people for these times.</p>}
    {excluded.length>0&&<details className="schedule-person-exclusions"><summary>Excluded people ({excluded.length})</summary><ul aria-label={`${ariaLabel} exclusions`}>{excluded.map(({person,reason})=><li key={person.id}>{person.name} · {reason}</li>)}</ul></details>}
  </div>;
}
