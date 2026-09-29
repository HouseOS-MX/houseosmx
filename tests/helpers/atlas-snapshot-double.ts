import {deriveAtlasClaimSupportEligibility,deriveAtlasRequiredFindings,type AtlasBoundedClaim} from "@/domain/atlas-physics-reasoning";
import type {GovernedPhysicsSnapshot} from "@/server/governed-physics-snapshot";

// Agent contract tests mock the storage reload boundary. Real selectors,
// fingerprints, storage drift and projection are tested with the actual loader.
export function atlasSnapshotDouble(context:Record<string,unknown>,request:string):GovernedPhysicsSnapshot{
 const source=context.claims as AtlasBoundedClaim[]|undefined;
 if(!source?.some(item=>item.kind==="PROPOSITION")||!source.some(item=>item.kind==="EVIDENCE"))throw new Error("Required governed snapshot is missing.");
 const proposition=source.find(item=>item.kind==="PROPOSITION")!.data as any;
 const canonicalClaims:AtlasBoundedClaim[]=[{id:`physics-scope:current:${context.sourceCutoff}`,kind:"SCOPE",data:{mode:"CURRENT",asOf:context.sourceCutoff}},...source.filter(item=>item.kind!=="SCOPE")];
 return{propertyId:String(context.propertyId),propositionId:String(context.resolvedPropositionId),versionRowId:String(context.resolvedVersionId),versionNumber:proposition.version,publishedState:"PUBLISHED",cutoff:String(context.sourceCutoff),sourceFingerprint:String(context.sourceFingerprint),proposition,evidence:[],canonicalClaims,epistemicEligibility:deriveAtlasClaimSupportEligibility(canonicalClaims),requiredFindings:deriveAtlasRequiredFindings(request,canonicalClaims)};
}
