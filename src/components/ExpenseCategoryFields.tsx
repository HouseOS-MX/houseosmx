"use client";

import { useMemo, useState } from "react";
import { expenseLevel1, level2For, level3For } from "@/config/finance/expense-taxonomy";

export function ExpenseCategoryFields({initial,onCategoryChange}:{initial?:{level1:string;level2:string;level3:string};onCategoryChange?:(category:{level1:string;level2:string;level3:string})=>void}={}){
  const [level1,setLevel1]=useState(initial?.level1||expenseLevel1[0]);
  const level2Options=useMemo(()=>level2For(level1),[level1]);
  const [level2,setLevel2]=useState(initial?.level2||level2Options[0]);
  const effectiveLevel2=level2Options.includes(level2)?level2:level2Options[0];
  const level3Options=useMemo(()=>level3For(level1,effectiveLevel2),[level1,effectiveLevel2]);
  const [level3,setLevel3]=useState(initial?.level3||level3Options[0]);
  const effectiveLevel3=level3Options.includes(level3)?level3:level3Options[0];

  const changeLevel1=(next:string)=>{
    const l2=level2For(next)[0];
    const l3=level3For(next,l2)[0];
    setLevel1(next); setLevel2(l2); setLevel3(l3);
    onCategoryChange?.({level1:next,level2:l2,level3:l3});
  };
  const changeLevel2=(next:string)=>{const l3=level3For(level1,next)[0];setLevel2(next);setLevel3(l3);onCategoryChange?.({level1,level2:next,level3:l3});};

  return <div className="expense-taxonomy-fields">
    <div className="field"><label>Level 1</label><select aria-label="Category level 1" name="expenseLevel1" value={level1} onChange={e=>changeLevel1(e.target.value)}>{expenseLevel1.map(x=><option key={x}>{x}</option>)}</select></div>
    <div className="field"><label>Level 2</label><select aria-label="Category level 2" name="expenseLevel2" value={effectiveLevel2} onChange={e=>changeLevel2(e.target.value)}>{level2Options.map(x=><option key={x}>{x}</option>)}</select></div>
    <div className="field"><label>Level 3</label><select aria-label="Category level 3" name="expenseLevel3" value={effectiveLevel3} onChange={e=>{setLevel3(e.target.value);onCategoryChange?.({level1,level2:effectiveLevel2,level3:e.target.value})}}>{level3Options.map(x=><option key={x}>{x}</option>)}</select></div>
  </div>;
}
