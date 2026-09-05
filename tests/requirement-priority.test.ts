import {describe,expect,it} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {compareRequirementSequence,requirementSequence} from "@/domain/requirement-priority";

const requirement=(id:string,patch:Partial<Requirement>={}):Requirement=>({id,key:id,propertyId:"8335835769864192",source:"SYSTEM",sourceRef:id,subjectType:"HOUSE",subjectId:id,observation:id,requiredOutcome:"Outcome",priority:"NORMAL",status:"OPEN",ownerFunction:"Front Desk",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-05T10:00:00.000Z",updatedAt:"2026-09-05T10:00:00.000Z",...patch});

describe("Requirement sequencing",()=>{
 it("always puts critical consequence ahead of cosmetic work",()=>{const critical=requirementSequence(requirement("critical",{priority:"CRITICAL"})),cosmetic=requirementSequence(requirement("cosmetic",{priority:"LOW"}));expect(compareRequirementSequence(critical,cosmetic)).toBeLessThan(0)});
 it("puts serious guest impact ahead of general urgent work",()=>{const guest=requirementSequence(requirement("guest",{source:"GUEST",priority:"HIGH"})),urgent=requirementSequence(requirement("urgent",{priority:"HIGH"}));expect(guest.class).toBe(2);expect(compareRequirementSequence(guest,urgent)).toBeLessThan(0)});
 it("puts imminent Cloudbeds operational protection ahead of general urgent work",()=>{const arrival=requirementSequence(requirement("arrival",{source:"CLOUDBEDS",priority:"HIGH"})),urgent=requirementSequence(requirement("urgent",{priority:"HIGH"}));expect(arrival.class).toBe(3);expect(compareRequirementSequence(arrival,urgent)).toBeLessThan(0)});
 it("uses nearer deadline before age within the same consequence class",()=>{const near=requirementSequence(requirement("near",{deadline:"2026-09-05T12:00:00.000Z"})),far=requirementSequence(requirement("far",{createdAt:"2026-09-04T10:00:00.000Z",deadline:"2026-09-05T16:00:00.000Z"}));expect(compareRequirementSequence(near,far)).toBeLessThan(0)});
 it("uses age when same class has no deadline distinction",()=>{const old=requirementSequence(requirement("old",{createdAt:"2026-09-04T10:00:00.000Z"}),null,Date.parse("2026-09-05T12:00:00.000Z")),fresh=requirementSequence(requirement("fresh",{createdAt:"2026-09-05T11:00:00.000Z"}),null,Date.parse("2026-09-05T12:00:00.000Z"));expect(compareRequirementSequence(old,fresh)).toBeLessThan(0)});
});
