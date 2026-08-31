import {describe,expect,it} from "vitest";
import {dataContracts,duplicateContractKeys} from "@/config/data-contracts";
import {sourceRegistry} from "@/config/integrations/source-registry";

describe("canonical data contracts",()=>{
  it("has one contract per canonical fact",()=>{expect(duplicateContractKeys()).toEqual([]);});
  it("routes core operational facts through canonical services",()=>{for(const key of ["live_occupancy","arrivals_departures","physical_housekeeping_condition","adr_revpar_revenue","collections_refunds","guest_identity_stay_history"]){const contract=dataContracts.find(row=>row.key===key);expect(contract).toBeDefined();expect(contract?.canonicalService.startsWith("adapter:")).toBe(false);}});
  it("keeps Parrot, WhatsApp and Diamo explicitly pending",()=>{const pending=dataContracts.filter(row=>row.pendingIntegration).map(row=>row.authoritativeSource).sort();expect(pending).toEqual(["DIAMO","PARROT","WHATSAPP"]);expect(sourceRegistry.PARROT.state).toBe("NOT_AVAILABLE_YET");expect(sourceRegistry.WHATSAPP.state).toBe("NOT_AVAILABLE_YET");expect(sourceRegistry.DIAMO.state).toBe("NOT_AVAILABLE_YET");});
});
