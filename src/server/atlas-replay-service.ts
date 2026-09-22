import {evaluateFrozenAtlasReplay,freezeAtlasReplayAnswer,reconstructAtlasReplayContext,type AtlasReplayCase,type AtlasReplayEvaluationRecord} from '@/domain/atlas-replay';
import {runAtlasModel} from '@/server/atlas-model-provider';

/**
 * Server-only Phase 8 adapter. It deliberately has no route and no persistence.
 * The model receives only the reconstructed replay context; outcome data enters
 * the evaluator only after the answer has been frozen.
 */
export async function runAtlasReplayEvaluation(value:AtlasReplayCase):Promise<AtlasReplayEvaluationRecord>{
 const context=reconstructAtlasReplayContext(value.replay);
 const frozen=await freezeAtlasReplayAnswer(value.replay,context,runAtlasModel);
 return evaluateFrozenAtlasReplay(value.replay,context,frozen,value.outcome);
}
