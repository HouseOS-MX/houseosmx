'use client';

import type {DormInput} from '@/domain/dorm-inspection';
import {useEffect, useRef, useState} from 'react';
import {normalizeCloudbedsWorkState, type CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {missingTurnoverAcceptanceCriteria, type TurnoverAcceptanceCriterionId} from '@/domain/turnover-acceptance';
import {checkCleaningSave, type CleaningSaveReceipt} from './housekeeping-confirmation';
import {getClientSecuritySnapshot, isClientSecurityCurrent, rejectCurrentAuthorization} from './client-security-context';

type Phase = 'RECORDED' | 'SAVING' | 'CHECKING' | 'CONFIRMED' | 'FAILED' | 'UNCONFIRMED';
export type InspectionFeedback = {
  id: string; title: string; phase: Phase; message: string;
  receipt?: CleaningSaveReceipt; requirementConfirmed?: boolean;
  intent?: string; alreadyInspected?: boolean;
};

function completeInspection(state:CloudbedsWorkState|null) {
  return state?.status==='VERIFIED' && state.verifier && state.acceptance?.verifiedBy===state.verifier &&
    Number.isFinite(Date.parse(state.acceptance.verifiedAt));
}

/** Local feedback and exact saved-only recovery. No automatic inspection replay. */
export function useFrontDeskInspectionAction(date: string, authorityScope: string) {
  const scope=JSON.stringify([authorityScope,date]);
  const [feedback, updateFeedback] = useState<InspectionFeedback | null>(null);
  const [feedbacks, updateFeedbacks] = useState<Record<string, InspectionFeedback>>({});
  const latest = useRef(feedbacks); latest.current = feedbacks;
  const setFeedback = (next: InspectionFeedback) => {
    updateFeedback(next);
    updateFeedbacks(rows => ({...rows, [next.id]: next}));
  };
  const [confirmed, setConfirmed] = useState<Record<string, CloudbedsWorkState>>({});
  const [revisions, setRevisions] = useState<Record<string, number>>({});
  const epoch = useRef(0);
  const activeScope = useRef(scope); activeScope.current = scope;
  const busy = useRef(false);
  const busyId = useRef<string | null>(null);
  const operation = useRef(0);
  const unresolved = useRef(new Set<string>());
  const completed = useRef(new Set<string>());
  useEffect(() => {
    updateFeedback(null); updateFeedbacks({}); setConfirmed({}); setRevisions({});
    busy.current = false; busyId.current = null; unresolved.current = new Set();
    completed.current = new Set();
    return () => { epoch.current++; };
  }, [scope]);

  const save = async (id: string, title: string, action: 'VERIFY' | 'REJECT', reason?: string,
    acceptanceCriteria?: readonly TurnoverAcceptanceCriterionId[], baseline?: string, expectedSourceRef?: string, refresh?: () => void, dorm?:DormInput) => {
    const intent=JSON.stringify([id,action,expectedSourceRef,baseline||'initial',reason||'',acceptanceCriteria||[],dorm]);
    if (busy.current || unresolved.current.has(id) || completed.current.has(intent)) return false;
    const security = getClientSecuritySnapshot();
    if (security.phase !== 'VERIFIED') return false;
    const generation = epoch.current;
    const current = () => activeScope.current === scope && epoch.current === generation && isClientSecurityCurrent(security);
    const token=++operation.current;
    busy.current = true; busyId.current = id;
    setFeedback({id, title, intent, phase: 'SAVING', message: 'Saving inspection…'});
    let receipt: CleaningSaveReceipt | undefined;
    let requirementConfirmed = false, sent = false, rejected = false, alreadyInspected = false;
    const retainUncertainty=()=>{
      if(activeScope.current!==scope||epoch.current!==generation||getClientSecuritySnapshot().identity!==security.identity)return;
      unresolved.current.add(id);
      setFeedback({id,title,intent,phase:'UNCONFIRMED',receipt,requirementConfirmed,alreadyInspected,message:'Access verification changed during this save. Check the saved inspection under your verified access; do not repeat it.'});
    };
    try {
      sent = true;
      const response = await fetch('/api/housekeeping/work', {
        method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify({date, workId: id, action, reason, acceptanceCriteria, expectedSourceRef,dorm}),
        signal: AbortSignal.timeout(25_000),
      });
      const body = await response.json().catch(() => null);
      if (!current()) {retainUncertainty();return false;}
      if (response.status === 401 || response.status === 403) {
        rejectCurrentAuthorization(security);
        return false;
      }
      if(response.status===409 && body?.refreshInspection){
        refresh?.();
        if(body.alreadyInspected){
          // The queue and the saved work feed are separate. Read this exact
          // bed now, without taking credit for another inspector's save.
          alreadyInspected=true;
          setFeedback({id,title,intent,phase:'CHECKING',message:'Checking the existing inspection…'});
          const result=await checkCleaningSave(date,id);
          if(!current()){retainUncertainty();return false;}
          if(!completeInspection(result.state))throw Error('The previous inspection could not be confirmed.');
          setConfirmed(rows=>({...rows,[id]:result.state!}));
          setRevisions(rows=>({...rows,[id]:result.revision}));
          setFeedback({id,title,intent,phase:'RECORDED',message:body.error});
          return false;
        }
      }
      const state = normalizeCloudbedsWorkState(body?.workState);
      const validState = body?.workState && Array.isArray(body.workState.evidence) &&
        state.status === (action === 'VERIFY' ? 'VERIFIED' : 'REJECTED') &&
        (action !== 'VERIFY' || Boolean(state.verifier && state.acceptance && !missingTurnoverAcceptanceCriteria(state.acceptance.criteria,state.acceptance.standard).length)) &&
        (action !== 'REJECT' || state.rejectionReason === reason);
      const committed = validState && (body?.committed === true || response.ok && body?.ok === true);
      if (committed && Number.isSafeInteger(body.workRevision) && body.workRevision >= 1) {
        receipt = {revision: body.workRevision, state};
      }
      rejected = !response.ok && response.status < 500 && Boolean(body) && !committed && body.committed !== 'UNKNOWN';
      requirementConfirmed = Boolean(response.ok && body?.ok === true && receipt);
      if (!receipt) throw new Error(body?.error || 'No save confirmation was received.');
      setFeedback({id, title, intent, phase: 'CHECKING', message: 'Checking the saved inspection…', receipt, requirementConfirmed});
      const result = await checkCleaningSave(date, id, receipt);
      if (!current()) {retainUncertainty();return false;}
      if (!result.receiptMatches || !result.state) throw new Error('The saved record does not match this inspection receipt.');
      setConfirmed(rows => ({...rows, [id]: result.state!}));
      setRevisions(rows => ({...rows, [id]: result.revision}));
      if (!requirementConfirmed) throw new Error('Inspection state was saved; Requirement confirmation remains incomplete.');
      completed.current.add(intent);
      setFeedback({id, title, intent, phase: 'CONFIRMED', message: action === 'VERIFY' ? 'Saved and confirmed · Verified ready.' : 'Saved and confirmed · Needs rework.', receipt, requirementConfirmed});
      return true;
    } catch (error) {
      if (!current()) {retainUncertainty();return false;}
      const uncertain = sent && !rejected;
      if (uncertain) unresolved.current.add(id);
      setFeedback({id, title, intent, alreadyInspected, phase: uncertain ? 'UNCONFIRMED' : 'FAILED', receipt, requirementConfirmed,
        message: uncertain ? `${receipt ? 'Inspection state was saved.' : 'Save outcome unconfirmed.'} Check saved inspection; do not repeat it. ${error instanceof Error ? error.message : ''}` : error instanceof Error ? error.message : 'Inspection was not saved.'});
      return false;
    } finally { if(operation.current===token&&activeScope.current===scope&&epoch.current===generation){busy.current=false;busyId.current=null;} }
  };

  const check = async (id?: string) => {
    const original = latest.current[id || feedback?.id || ''];
    if (!original || busy.current) return;
    const security = getClientSecuritySnapshot();
    if (security.phase !== 'VERIFIED') return;
    const generation = epoch.current;
    const current = () => activeScope.current === scope && epoch.current === generation && isClientSecurityCurrent(security);
    const token=++operation.current;
    busy.current = true; busyId.current = original.id;
    setFeedback({...original, phase: 'CHECKING', message: 'Checking saved inspection without repeating it…'});
    try {
      const result = await checkCleaningSave(date, original.id, original.receipt);
      if (!current()) return;
      if (result.state) {
        setConfirmed(rows => ({...rows, [original.id]: result.state!}));
        setRevisions(rows => ({...rows, [original.id]: result.revision}));
      }
      if(original.alreadyInspected&&completeInspection(result.state)){
        unresolved.current.delete(original.id);
        setFeedback({...original,phase:'RECORDED',message:'A complete inspection is already saved. No inspection was repeated.'});
        return;
      }
      const proven = result.receiptMatches && original.requirementConfirmed;
      if (proven) {unresolved.current.delete(original.id);if(original.intent)completed.current.add(original.intent);}
      setFeedback({...original, phase: proven ? 'CONFIRMED' : 'UNCONFIRMED', message: proven ? 'Saved inspection confirmed from the matching canonical record.' : result.receiptMatches ? 'Saved inspection state confirmed; Requirement confirmation remains incomplete. No inspection was repeated.' : `Current saved state: ${result.state?.status || 'not recorded'}. No receipt proves this original attempt. No inspection was repeated.`});
    } catch (error) {
      if (current()) setFeedback({...original, phase: 'UNCONFIRMED', message: error instanceof Error ? error.message : 'Saved inspection is unavailable. No action was repeated.'});
    } finally {
      if(operation.current===token&&activeScope.current===scope&&epoch.current===generation){
        busy.current=false;busyId.current=null;
        if(!isClientSecurityCurrent(security)&&getClientSecuritySnapshot().identity===security.identity)setFeedback({...original,phase:'UNCONFIRMED',message:'Access verification changed while checking. The saved inspection remains unconfirmed; no action was repeated.'});
      }
    }
  };
  return {feedback, feedbacks, confirmed, revisions, save, check, busy: () => busy.current, blocked: (id: string) => busyId.current === id || unresolved.current.has(id)};
}
