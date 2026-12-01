import { getSharedDocument, saveSharedDocument } from './house-store';
import { TURNOVER_TRAINING_PROPERTY, type TurnoverTrainingPolicy } from '@/domain/turnover-training';
export const TURNOVER_TRAINING_SCOPE = 'turnover-training-apapacho-v1';
/** Explicit property policy, active from Dec 1; a saved override can restore regular workflow. */
export async function readTurnoverTrainingPolicy(): Promise<TurnoverTrainingPolicy> {
    const propertyId = process.env.CLOUDBEDS_PROPERTY_ID || TURNOVER_TRAINING_PROPERTY;
    if (propertyId !== TURNOVER_TRAINING_PROPERTY)
        return { propertyId, enabled: false, available: true, revision: 0 };
    try {
        const doc = await getSharedDocument(TURNOVER_TRAINING_SCOPE);
        if (!doc)
            return { propertyId, enabled: true, available: true, revision: 0 };
        const row = doc.state as {
            propertyId?: unknown;
            enabled?: unknown;
            version?: unknown;
        } | null;
        if (!row || row.propertyId !== propertyId || row.version !== 1 || typeof row.enabled !== 'boolean' ||
            !Number.isSafeInteger(doc.revision) || doc.revision < 1)
            throw Error('Training policy is unavailable.');
        return { propertyId, enabled: row.enabled, available: true, revision: doc.revision };
    }
    catch {
        return { propertyId, enabled: false, available: false, revision: 0 };
    }
}
export async function changeTurnoverTrainingPolicy(input: {
    enabled: boolean;
    expectedRevision: number;
    actor: string;
    reason: string;
}) {
    const current = await readTurnoverTrainingPolicy();
    if (!current.available || current.propertyId !== TURNOVER_TRAINING_PROPERTY)
        throw Error('Current training policy is unavailable.');
    if (current.revision !== input.expectedRevision)
        return { ok: false as const, current };
    const old = await getSharedDocument(TURNOVER_TRAINING_SCOPE);
    if ((old?.revision || 0) !== input.expectedRevision)
        return { ok: false as const, current: await readTurnoverTrainingPolicy() };
    const prior = old?.state as {
        history?: unknown[];
    } | undefined;
    const now = new Date().toISOString();
    const entry = { enabled: input.enabled, actor: input.actor, reason: input.reason.trim(), at: now };
    const saved = await saveSharedDocument(TURNOVER_TRAINING_SCOPE, {
        propertyId: current.propertyId, version: 1, enabled: input.enabled,
        history: [...(Array.isArray(prior?.history) ? prior.history : []), entry],
    }, input.expectedRevision, input.actor);
    return saved.ok ? { ok: true as const, current: { ...current, enabled: input.enabled, revision: saved.document.revision } } :
        { ok: false as const, current: await readTurnoverTrainingPolicy() };
}
