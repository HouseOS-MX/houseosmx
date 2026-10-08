import {parsePropertyContext, type PropertyContext} from "@/domain/property-context";
import {apapacho} from "@/config/properties/apapacho";

/** Passive compatibility data; no runtime consumer adopts this context yet. */
export const apapachoPropertyContext: PropertyContext = parsePropertyContext({
  housePackageId: apapacho.id,
  // Preserve the existing operational identity, independently of any provider ID.
  operationalPropertyId: "8335835769864192",
  publicIdentity: {
    name: apapacho.name,
    city: apapacho.city,
    country: apapacho.country,
    labels: {
      shortLabel: "APAPACHO · CDMX",
      accessLabel: "Apapacho · authenticated operating access",
      summaryLabel: `Centro Histórico · CDMX · ${apapacho.bedCount} beds · ${apapacho.privateRoomCount} private rooms`,
    },
  },
});

/** Explicit package selection only; unknown or missing selections have no fallback. */
export function selectApapachoPropertyContext(housePackageId: string): PropertyContext {
  if (housePackageId !== apapachoPropertyContext.housePackageId) {
    throw new Error("Unsupported House Package ID for the Apapacho compatibility context.");
  }
  return parsePropertyContext(apapachoPropertyContext);
}
