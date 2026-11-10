import {getSharedDocument} from './house-store';
import {schedulePropertyId} from '@/domain/schedule-templates';

/** Only explicit canonical DEVELOPMENT authority unlocks past planned staffing. */
export async function developmentScheduleAmendments(){
 const document=await getSharedDocument('operating-mode');
 const state=document?.state as {propertyId?:unknown;mode?:unknown}|null;
 return !!document?.revision&&state?.propertyId===schedulePropertyId&&state.mode==='DEVELOPMENT';
}
