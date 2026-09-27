import "server-only";
import {eligibleRequirementEvidence,type PhysicsEvidenceCandidate} from "@/domain/physics-evidence-candidate";
import {listAllRequirements} from "@/server/binding-store";

export async function listPhysicsEvidenceCandidates(propertyId:string):Promise<PhysicsEvidenceCandidate[]>{
 const requirements=await listAllRequirements({propertyId});
 return eligibleRequirementEvidence(requirements);
}

export async function getPhysicsEvidenceCandidate(propertyId:string,evidenceId:string){
 return (await listPhysicsEvidenceCandidates(propertyId)).find(item=>item.evidenceId===evidenceId)||null;
}
