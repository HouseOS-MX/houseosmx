"use client";
import ContextualHandover from '@/components/ContextualHandover';
import {DailyBriefNarrative} from "@/components/DailyBriefNarrative";

export default function Briefing(){return <div className="page"><DailyBriefNarrative mode="page"/><ContextualHandover context="house" compact/></div>;}
