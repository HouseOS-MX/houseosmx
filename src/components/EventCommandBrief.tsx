import React from "react";
import {EventExecutionPlan} from "@/components/EventExecutionPlan";
import type {EventPlan} from "@/domain/tools";
import {EventCommandReference} from "./EventBriefContext";

export function EventCommandBrief({plan,referenceOnly=false}:{plan:EventPlan;referenceOnly?:boolean}){
  return <EventCommandReference plan={plan}>
    {!referenceOnly&&<EventExecutionPlan plan={plan}/>}
  </EventCommandReference>;
}
