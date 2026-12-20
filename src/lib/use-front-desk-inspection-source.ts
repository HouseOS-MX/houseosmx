'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {readFrontDeskSource,FRONT_DESK_QUEUE_SOURCE} from './front-desk-source-read';
import {currentInspectionQueue} from '@/domain/inspection-day-summary';
import {getClientSecuritySnapshot, isClientSecurityCurrent, rejectCurrentAuthorization} from './client-security-context';


type Snapshot = {scope: string; queue: CloudbedsWorkQueue | null; error: string; restricted: boolean};

export {currentInspectionQueue};
/** One existing saved-source read. A failed refresh retains layout/input, never authority. */
export function useFrontDeskInspectionSource(date: string, authorityScope: string) {
  const scope=JSON.stringify([authorityScope,date]);
  const [snapshot, setSnapshot] = useState<Snapshot>({scope, queue: null, error: '', restricted: false});
  const accepted = useRef<Snapshot>(snapshot);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const pending = useRef<{scope: string; controller: AbortController; promise: Promise<void>} | null>(null);

  useEffect(() => {
    accepted.current = {scope, queue: null, error: '', restricted: false};
    setSnapshot(accepted.current);
    return () => { pending.current?.controller.abort(); pending.current = null; };
  }, [scope]);

  const refresh = useCallback((force = false): Promise<void> => {
    if (pending.current?.scope === scope && !force) return pending.current.promise;
    if (force) {pending.current?.controller.abort();pending.current=null;}
    const controller = new AbortController();
    const security = getClientSecuritySnapshot();
    const current = () => activeScope.current === scope && isClientSecurityCurrent(security) && !controller.signal.aborted;
    const apply = (next: Snapshot) => { accepted.current = next; setSnapshot(next); };
    const promise = (async () => {
      try {
        const accept=(response:{ok:boolean;status:number;body:CloudbedsWorkQueue})=>{
          const body = response.body;
          if (!current()) return;
          if (response.status === 401 || response.status === 403) {
            apply({scope, queue: null, restricted: true, error: 'Inspection access is unavailable. Check your current access.'});
            rejectCurrentAuthorization(security);
            return;
          }
          if (!response.ok || !body?.ok || !Array.isArray(body.turnover) || !Array.isArray(body.arrivalReadiness) ||
            !Number.isSafeInteger(body.counts?.turnoverItems) || body.counts.turnoverItems < 0 ||
            body.turnover.some((item: {id?: unknown}) => !item || typeof item.id !== 'string' || !item.id) ||
            new Set(body.turnover.map((item: {id: string}) => item.id)).size !== body.turnover.length ||
            !currentInspectionQueue(body, date, Date.now())) {
            throw new Error('Current inspection source is unavailable or expired. No empty queue or release is inferred.');
          }
          const previous = accepted.current.scope === scope ? accepted.current.queue : null;
          if (previous && Date.parse(body.asOf) < Date.parse(previous.asOf)) {
            throw new Error('An older readiness response was ignored. Current inspection availability is unconfirmed.');
          }
          if (previous?.turnoverTraining && (!body.turnoverTraining ||
            !Number.isSafeInteger(body.turnoverTraining.revision) || body.turnoverTraining.revision < previous.turnoverTraining.revision)) {
            throw new Error('The saved training control could not be reconfirmed. Inspection actions are paused.');
          }
          if(previous?.physicalBlocks&&!body.physicalBlocks){
            throw new Error('Current physical hold controls are unavailable. Inspection actions are paused.');
          }
          apply({scope, queue: body, error: '', restricted: false});
        };
        const response=await readFrontDeskSource<CloudbedsWorkQueue>(FRONT_DESK_QUEUE_SOURCE,controller.signal,force,early=>{
          // A complete, validated queue can restore inspection controls before
          // the separate inventory map finishes. Never replace a current map
          // during an ordinary refresh.
          if(accepted.current.error||!currentInspectionQueue(accepted.current.queue,date,Date.now()))accept(early);
        });
        accept(response);
      } catch (error) {
        if (!current()) return;
        const queue = accepted.current.scope === scope ? accepted.current.queue : null;
        apply({scope, queue, restricted: false, error: error instanceof Error ? error.message : 'Inspection source unavailable.'});
      } finally {
        if (pending.current?.controller === controller) pending.current = null;
      }
    })();
    pending.current = {scope, controller, promise};
    return promise;
  }, [date, scope]);

  const visible = snapshot.scope === scope ? snapshot : {scope, queue: null, error: '', restricted: false};
  return {...visible, refresh};
}
