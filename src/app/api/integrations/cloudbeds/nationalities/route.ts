import {authorizeDataAccess} from '@/server/data-access';
import {getCanonicalCloudbedsNationalities} from "@/server/cloudbeds-sync";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(){
  const auth=await authorizeDataAccess(["REPORT_GUEST_VIEW"]);if('response' in auth)return auth.response;
  try{
    const result=await getCanonicalCloudbedsNationalities();
    return Response.json({ok:true,source:"cloudbeds",nationalityBasis:"EXPLICIT_NATIONALITY_FIELDS_ONLY",residenceCountryBasis:"PROFILE_COUNTRY_FIELDS_ONLY",guestCountriesRepresentedBasis:"EXPLICIT_NATIONALITY_THEN_RESIDENCE_COUNTRY",date:result.data.date,asOf:result.data.asOf,nationalities:result.data.nationalities,residenceCountries:result.data.residenceCountries,guestCountriesRepresented:result.data.guestCountriesRepresented,nationalityTruth:result.data.nationalityTruth,residenceCountryTruth:result.data.residenceCountryTruth,nationalityDiagnostics:result.data.diagnostics,sync:result.sync},{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,source:"cloudbeds",error:"Guest nationality data unavailable."},{status:503,headers:{"cache-control":"no-store"}});
  }
}
