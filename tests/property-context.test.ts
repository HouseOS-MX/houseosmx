import {describe, expect, it} from "vitest";
import {parsePropertyContext, serializePublicPropertyContext, type ExternalProviderIdentity} from "@/domain/property-context";
import {apapachoPropertyContext, selectApapachoPropertyContext} from "@/config/properties/apapacho-context";
import {apapacho} from "@/config/properties/apapacho";

const syntheticContext = () => ({
  housePackageId: "synthetic-house",
  operationalPropertyId: "legacy-operation-17",
  publicIdentity: {
    name: "Synthetic House",
    city: "Synthetic City",
    country: "Synthetic Country",
    labels: {shortLabel: "SYNTHETIC", accessLabel: "Synthetic access", summaryLabel: "Synthetic summary"},
  },
});

describe("passive Property Context", () => {
  it("validates Apapacho and preserves established package, operational and public identities", () => {
    expect(parsePropertyContext(apapachoPropertyContext)).toEqual({
      housePackageId: "apapacho",
      operationalPropertyId: "8335835769864192",
      publicIdentity: {
        name: "Apapacho",
        city: "Mexico City",
        country: "Mexico",
        labels: {
          shortLabel: "APAPACHO · CDMX",
          accessLabel: "Apapacho · authenticated operating access",
          summaryLabel: "Centro Histórico · CDMX · 122 beds · 6 private rooms",
        },
      },
    });
    expect(apapachoPropertyContext.housePackageId).toBe(apapacho.id);
    expect(apapachoPropertyContext.publicIdentity.name).toBe(apapacho.name);
  });

  it("accepts a synthetic House without imposing an Apapacho or provider identity", () => {
    const context = parsePropertyContext(syntheticContext());
    expect(context.housePackageId).toBe("synthetic-house");
    expect(context.operationalPropertyId).toBe("legacy-operation-17");
    expect(context).not.toHaveProperty("cloudbedsPropertyId");
  });

  it("keeps package, operational and external provider identities independent", () => {
    const input = syntheticContext();
    const provider: ExternalProviderIdentity = {provider: "synthetic-provider", externalId: "provider-site-29"};
    const context = parsePropertyContext({...input, providerIdentity: provider});
    expect(context).toEqual(input);
    expect(context.housePackageId).not.toBe(context.operationalPropertyId);
    expect(context.operationalPropertyId).not.toBe(provider.externalId);
    expect(context).not.toHaveProperty("providerIdentity");
    expect(parsePropertyContext({...input, operationalPropertyId: "other-operation"}).housePackageId).toBe(input.housePackageId);
  });

  it("permits coincident strings without treating their distinct roles as interchangeable", () => {
    expect(parsePropertyContext({...syntheticContext(), operationalPropertyId: "synthetic-house"})).toMatchObject({
      housePackageId: "synthetic-house", operationalPropertyId: "synthetic-house",
    });
  });

  it.each([null, undefined, [], "synthetic", 17])("rejects invalid context input %s", value => {
    expect(() => parsePropertyContext(value)).toThrow(/must be an object/);
  });

  it.each(["housePackageId", "operationalPropertyId"] as const)("requires explicit %s", field => {
    const input: Record<string, unknown> = syntheticContext();
    delete input[field];
    expect(() => parsePropertyContext(input)).toThrow(new RegExp(field));
  });

  it.each(["", "   ", " synthetic", "synthetic ", "synthetic house", "synthetic\nhouse", 17, null, [], {}])(
    "rejects empty or invalid identity %s without normalizing it", value => {
      for (const field of ["housePackageId", "operationalPropertyId"]) {
        expect(() => parsePropertyContext({...syntheticContext(), [field]: value})).toThrow(new RegExp(field));
      }
    },
  );

  it.each([null, [], "Synthetic"])("rejects invalid public identity or labels %s", value => {
    expect(() => parsePropertyContext({...syntheticContext(), publicIdentity: value})).toThrow(/publicIdentity/);
    const input = syntheticContext();
    expect(() => parsePropertyContext({...input, publicIdentity: {...input.publicIdentity, labels: value}})).toThrow(/publicIdentity.labels/);
  });

  it.each(["name", "city", "country"])("requires nonempty public %s", field => {
    for (const value of [undefined, "", "   ", 17]) {
      const input = syntheticContext();
      expect(() => parsePropertyContext({...input, publicIdentity: {...input.publicIdentity, [field]: value}})).toThrow(new RegExp(field));
    }
  });

  it.each(["shortLabel", "accessLabel", "summaryLabel"])("requires nonempty %s", field => {
    for (const value of [undefined, "", "   ", false]) {
      const input = syntheticContext();
      expect(() => parsePropertyContext({...input, publicIdentity: {...input.publicIdentity, labels: {...input.publicIdentity.labels, [field]: value}}})).toThrow(new RegExp(field));
    }
  });

  it("serializes only allowlisted public fields, including when input has private extras or toJSON", () => {
    const input = syntheticContext();
    const contaminated = {
      ...input,
      token: "synthetic-private-token",
      credentials: {apiKey: "synthetic-private-key"},
      database: {connectionString: "synthetic-private-connection"},
      providerIdentity: {provider: "synthetic-provider", externalId: "provider-site-29"},
      toJSON: () => ({secret: "synthetic-private-hook"}),
      publicIdentity: {
        ...input.publicIdentity,
        serviceRoleKey: "synthetic-private-role-key",
        labels: {...input.publicIdentity.labels, password: "synthetic-private-password"},
      },
    };
    const serialized = serializePublicPropertyContext(contaminated);
    expect(JSON.parse(serialized)).toEqual(input);
    expect(serialized).not.toMatch(/synthetic-private|provider-site-29|credentials|connectionString|serviceRoleKey|password|toJSON/);
    expect(serializePublicPropertyContext(apapachoPropertyContext)).toBe(JSON.stringify(apapachoPropertyContext));
  });

  it("does not echo invalid input or its secret extras in validation errors", () => {
    expect(() => serializePublicPropertyContext({...syntheticContext(), housePackageId: {token: "synthetic-private"}}))
      .toThrow("housePackageId must be a nonempty string.");
  });

  it("copies nested public values instead of sharing mutable input objects", () => {
    const input = syntheticContext(), context = parsePropertyContext(input);
    input.publicIdentity.labels.shortLabel = "Changed fixture";
    expect(context.publicIdentity.labels.shortLabel).toBe("SYNTHETIC");
  });

  it("selects only an explicitly requested Apapacho package", () => {
    const selected = selectApapachoPropertyContext("apapacho");
    expect(selected).toEqual(apapachoPropertyContext);
    expect(selected).not.toBe(apapachoPropertyContext);
    expect(selected.publicIdentity.labels).not.toBe(apapachoPropertyContext.publicIdentity.labels);
  });

  it.each(["synthetic-house", "", " ", "Apapacho", "apapacho ", "8335835769864192"])(
    "rejects unsupported selection %s rather than falling back to Apapacho", housePackageId => {
      expect(() => selectApapachoPropertyContext(housePackageId)).toThrow(/Unsupported House Package ID/);
    },
  );
});
