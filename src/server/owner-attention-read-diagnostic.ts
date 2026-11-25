import {AsyncLocalStorage} from 'node:async_hooks';

const phases=['SAVED_INPUTS','BASELINE_RPC','BASELINE_SHAPE','BASELINE_VERSION','POPULATION_OTHER','VERSIONS_RPC','PROOF_SHAPE','PROOF_ENVELOPE','PROOF_DATE','PROOF_ROWS','PROOF_ROW_ID','PROOF_ROW_VERSION','PROOF_ORIGINAL','PROOF_ROW_CONTEXT','PROOF_SOURCE_CLOCK','READ_CHANGED_SECOND','OUTPUT_SHAPE'] as const;
export type OwnerReadPhase=typeof phases[number];
export type OwnerReadDiagnostic={phase:OwnerReadPhase;attempt:1|2};
const context=new AsyncLocalStorage<OwnerReadDiagnostic>();

/** Private observation of one authorized Owner list read. No error, source or
 * record is retained. Other readers have no context and these hooks are inert. */
export const createOwnerReadDiagnostic=():OwnerReadDiagnostic=>({phase:'SAVED_INPUTS',attempt:1});
export function withOwnerReadDiagnostic<T>(value:OwnerReadDiagnostic,run:()=>T):T{return context.run(value,run);}
export function ownerReadPhase(phase:OwnerReadPhase){const value=context.getStore(),previous=value?.phase;if(value)value.phase=phase;return previous;}
export function ownerReadAttempt(attempt:1|2){const value=context.getStore();if(value)value.attempt=attempt;}
export function ownerReadDiagnosticHeaders(value?:OwnerReadDiagnostic):Record<string,string>{
 if(!value||!phases.includes(value.phase)||(value.attempt!==1&&value.attempt!==2))return{};
 return{'x-houseos-owner-review-phase':value.phase,'x-houseos-owner-review-attempt':String(value.attempt)};
}
