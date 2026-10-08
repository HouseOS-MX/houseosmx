export interface PublicPropertyIdentity {
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly labels: {
    readonly shortLabel: string;
    readonly accessLabel: string;
    readonly summaryLabel: string;
  };
}

/** Nonsecret House identity. Operational IDs retain their existing persistence meaning. */
export interface PropertyContext {
  readonly housePackageId: string;
  readonly operationalPropertyId: string;
  readonly publicIdentity: PublicPropertyIdentity;
}

/** Provider-owned identity is resolved separately, never inferred from a House ID. */
export interface ExternalProviderIdentity {
  readonly provider: string;
  readonly externalId: string;
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${field} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string, identity = false): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} must be a nonempty string.`);
  }
  if (identity && (value !== value.trim() || /\s/.test(value))) {
    throw new Error(`${field} must not contain whitespace.`);
  }
  return value;
}

/** Validate required fields and copy only the public contract; never infer missing identity. */
export function parsePropertyContext(value: unknown): PropertyContext {
  const context = record(value, "Property Context");
  const publicIdentity = record(context.publicIdentity, "publicIdentity");
  const labels = record(publicIdentity.labels, "publicIdentity.labels");
  return {
    housePackageId: requiredText(context.housePackageId, "housePackageId", true),
    operationalPropertyId: requiredText(context.operationalPropertyId, "operationalPropertyId", true),
    publicIdentity: {
      name: requiredText(publicIdentity.name, "publicIdentity.name"),
      city: requiredText(publicIdentity.city, "publicIdentity.city"),
      country: requiredText(publicIdentity.country, "publicIdentity.country"),
      labels: {
        shortLabel: requiredText(labels.shortLabel, "publicIdentity.labels.shortLabel"),
        accessLabel: requiredText(labels.accessLabel, "publicIdentity.labels.accessLabel"),
        summaryLabel: requiredText(labels.summaryLabel, "publicIdentity.labels.summaryLabel"),
      },
    },
  };
}

/** Explicit allowlist prevents extra credential, connection or provider fields escaping. */
export function serializePublicPropertyContext(value: unknown): string {
  return JSON.stringify(parsePropertyContext(value));
}
