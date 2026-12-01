'use client';
import { useEffect, useRef, useState } from 'react';
import { useAccessSession } from './AccessGate';
import { hasPermission, hasPropertyAccess } from '@/config/access/permissions';
import { TURNOVER_TRAINING_PROPERTY, type TurnoverTrainingPolicy } from '@/domain/turnover-training';
export function TurnoverTrainingNotice({ policy, onConfirmedChange }: {
    policy?: TurnoverTrainingPolicy;
    onConfirmedChange?: () => void;
}) {
    const { profile, verification } = useAccessSession();
    const [reason, setReason] = useState(''), [pending, setPending] = useState(false), [feedback, setFeedback] = useState('');
    const active = useRef(true);
    useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
    if (!policy)
        return null;
    const canEdit = verification === 'AUTHENTICATED' && profile && hasPermission(profile, 'SYSTEM_CONFIG_EDIT') && hasPropertyAccess(profile, TURNOVER_TRAINING_PROPERTY);
    const change = async () => {
        if (!canEdit || pending || !reason.trim() || !policy.available)
            return;
        const enabled = !policy.enabled;
        setPending(true);
        setFeedback('Saving workflow setting…');
        try {
            const response = await fetch('/api/housekeeping/training', { method: 'PUT', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ enabled, expectedRevision: policy.revision, reason: reason.trim() }) });
            const result = await response.json();
            if (!response.ok || !result.ok)
                throw Error(result.error || 'Workflow setting was not confirmed.');
            const read = await fetch('/api/housekeeping/training', { cache: 'no-store' });
            const saved = await read.json();
            if (!read.ok || !saved.ok || !saved.policy?.available || saved.policy.propertyId !== TURNOVER_TRAINING_PROPERTY ||
                saved.policy.enabled !== enabled || !Number.isSafeInteger(result.current?.revision) || !Number.isSafeInteger(saved.policy.revision) || saved.policy.revision < result.current.revision)
                throw Error('Save outcome unconfirmed. Check the current workflow before trying again.');
            if (active.current) {
                setFeedback(enabled ? 'Training handoff saved and confirmed.' : 'Regular workflow saved and confirmed.');
                setReason('');
                onConfirmedChange?.();
            }
        }
        catch (error) {
            if (active.current)
                setFeedback(error instanceof Error ? error.message : 'Workflow setting is unconfirmed.');
        }
        finally {
            if (active.current)
                setPending(false);
        }
    };
    return <div className="policy" data-turnover-training={policy.available ? policy.enabled ? 'enabled' : 'regular' : 'unavailable'}>
    <p>{!policy.available ? 'Training handoff setting is unavailable. Direct training inspection is disabled; the regular workflow remains available.' : policy.enabled ?
            'Apapacho training handoff · 11:00–13:30 Turnover · from 13:30 Awaiting inspection (Mexico City). Released checkout beds need no Housekeeping Start or Submit. Only an authorized physical inspection can mark Ready; failed checks need rework.' :
            'Regular workflow · Housekeeping Start and Submit are required before independent inspection.'}</p>
    {canEdit && <details><summary>Change temporary handoff</summary><label>Reason<input value={reason} onChange={event => setReason(event.target.value)} disabled={pending} maxLength={500}/></label>
      <button type="button" className="btn" disabled={pending || !policy.available || !reason.trim()} onClick={change}>{pending ? 'Saving…' : policy.enabled ? 'Use regular workflow' : 'Use training handoff'}</button>
    </details>}
    {feedback && <p role="status">{feedback}</p>}
  </div>;
}
