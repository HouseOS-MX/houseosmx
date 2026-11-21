import 'server-only';
import imported from '@/config/properties/apapacho-q4-plan-import.json';
import {isBusinessPlanSnapshot,type BusinessPlanSnapshot} from '@/domain/business-plan';
import {withBusinessPlanReview} from '@/server/business-plan-review';

/** Reviewed file import only. Replacing it requires source reread/reconciliation and normal code review.
 * This is deliberately not a Graph integration, new job, or read of operational shared documents. */
export function readBusinessPlanSnapshot():BusinessPlanSnapshot{
 if(!isBusinessPlanSnapshot(imported))throw new Error('Reviewed business-plan import is unavailable.');
 return withBusinessPlanReview(imported);
}
