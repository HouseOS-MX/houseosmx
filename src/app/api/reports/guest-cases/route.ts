import {cookies} from 'next/headers';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {caseReportSelection,guestCasesReport} from '@/domain/guest-case-report';
import type {GuestCase} from '@/domain/types';
import {permissionDenied,resolvedAccessProfileForUser} from '@/server/access-control';
import {readSharedDocumentFields,sessionUser} from '@/server/house-store';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
const failure=(error:string,status:number)=>Response.json({ok:false,error},{status,headers});
const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';

export async function GET(request:Request){
 try{
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!user)return failure('Sign in to view guest cases.',401);
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPropertyAccess(profile,propertyId))return failure('Property access required.',403);
  for(const permission of ['TOOLS_REPORTS','REPORT_GUEST_VIEW','GUEST_CASE_VIEW'] as const){
   if(!hasPermission(profile,permission))return permissionDenied(permission);
  }
  const query=new URL(request.url).searchParams;
  if([...query.keys()].some(key=>!['startDate','endDate','status'].includes(key)||query.getAll(key).length!==1))return failure('Unexpected report selection.',400);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let selection;
  try{selection=caseReportSelection(query.get('startDate')??'',query.get('endDate')??'',query.get('status')??'ALL',today);}
  catch(error){return failure((error as Error).message,400);}
  // History is stored with each case in the saved House. A report never initializes or rolls over that document.
  const source=await readSharedDocumentFields('house',['guestCases']);
  const cases=(source?.state as {guestCases?:GuestCase[]}|null)?.guestCases;
  if(!Array.isArray(cases))return failure('Saved guest cases are unavailable. Try again.',503);
  const report=guestCasesReport(cases,selection,propertyId,hasPermission(profile,'GUEST_SENSITIVE_DATA'));
  return Response.json({ok:true,report,canExport:hasPermission(profile,'REPORT_EXPORT')},{headers});
 }catch{return failure('Saved guest cases are unavailable. Try again.',503);}
}
