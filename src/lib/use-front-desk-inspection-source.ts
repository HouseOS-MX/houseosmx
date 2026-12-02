'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {canonicalHousekeepingActionDateAllowed} from '@/domain/housekeeping-day-view';
import {operatingDateFor} from '@/domain/operating-day';
import {getClientSecuritySnapshot, isClientSecurityCurrent, rejectCurrentAuthorization} from './client-security-context';

const MAX_SOURCE_AGE = 5 * 60_000;
type Snapshot = {scope: string; queue: CloudbedsWorkQueue | null; error: string; restricted: boolean};

export function currentInspectionQueue(queue: CloudbedsWorkQueue | null, date: string, now: number) {
  const age = now - Date.parse(queue?.asOf || '');
  const physical=queue?.physicalBlocks;
  const physicalKnown=!physical || physical.status==='CURRENT'&&Array.isArray(physical.unitIds)&&physical.unitIds.every(id=>typeof id==='string'&&Boolean(id));
  return Boolean(queue && queue.property?.id === '8335835769864192' && date === operatingDateFor(new Date(now)) &&
    physicalKnown &&
    canonicalHousekeepingActionDateAllowed(queue.date,new Date(now)) &&
    (!queue.turnoverTraining || queue.turnoverTraining.available === true &&
      typeof queue.turnoverTraining.enabled === 'boolean' && Number.isSafeInteger(queue.turnoverTraining.revision) &&
      queue.turnoverTraining.revision >= 0 && queue.turnoverTraining.propertyId === queue.property.id) &&
    queue.sourceFreshness === 'LIVE' && queue.housekeepingAvailable === true &&
    Number.isFinite(age) && age >= 0 && age <= MAX_SOURCE_AGE);
}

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
        const response = await fetch('/api/integrations/cloudbeds/operations', {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]),
        });
        const body = await response.json();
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
