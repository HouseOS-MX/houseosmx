/** Deployment containment, not multi-tenant isolation. Error output must never
 * contain environment values: the result is safe to attach to a support ticket. */
export const HOUSEOS_DEPLOYED_PROPERTY = "8335835769864192";
export const HOUSEOS_PRODUCTION_DATABASE_REF = "ovpcjlrafcvqiholopfd";
export type DeploymentEnvironment = Record<string, string | undefined>;
export type DeploymentBoundaryIssue = {code: string; message: string};

export function isIsolatedDeployment(env: DeploymentEnvironment): boolean {
  const target = env.VERCEL_TARGET_ENV?.trim();
  return env.VERCEL_ENV === "preview" ||
    (Boolean(env.VERCEL) && env.VERCEL_ENV === "development") ||
    (Boolean(target) && target !== "production" && target !== "development");
}

/** Pure configuration check. It does not authenticate a key or contact a server. */
export function deploymentBoundaryIssues(env: DeploymentEnvironment = process.env): DeploymentBoundaryIssue[] {
  const issues: DeploymentBoundaryIssue[] = [];
  const add = (code: string, message: string) => issues.push({code, message});
  for (const name of ["CLOUDBEDS_PROPERTY_ID", "HOUSEOS_PROPERTY_ID"]) {
    if (env[name]?.trim() && env[name]?.trim() !== HOUSEOS_DEPLOYED_PROPERTY) {
      add("PROPERTY_MISMATCH", "This House OS build is restricted to its configured single property. Cross-property runtime is not supported.");
    }
  }
  if (env.VERCEL && !["production", "preview", "development"].includes(env.VERCEL_ENV ?? "")) {
    add("HOST_ENV_UNDECLARED", "Hosted environment is not identified. Enable platform system environment variables; do not manually impersonate production.");
  }
  if (env.VERCEL && env.HOUSEOS_E2E === "1") {
    add("HOSTED_TEST_FIXTURES_FORBIDDEN", "Hosted deployments must not enable local E2E test fixtures.");
  }
  if (!isIsolatedDeployment(env)) return issues;

  if (env.HOUSEOS_PREVIEW_ISOLATED !== "true") {
    add("PREVIEW_NOT_ISOLATED", "Preview access requires explicit isolated storage configuration.");
  }
  const expected = env.HOUSEOS_PREVIEW_SUPABASE_REF?.trim();
  const validRef = Boolean(expected && /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/.test(expected));
  if (!validRef || expected === HOUSEOS_PRODUCTION_DATABASE_REF) {
    add("PREVIEW_REFERENCE_INVALID", "Preview requires a separate Supabase project reference; the production database is forbidden.");
  }
  const urls = [env.SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_URL].map(value => value?.trim()).filter((value): value is string => Boolean(value));
  if (!urls.length) add("PREVIEW_STORAGE_MISSING", "Preview managed storage is not configured.");
  for (const value of urls) {
    let url: URL;
    try { url = new URL(value); } catch {
      add("PREVIEW_URL_INVALID", "Preview database URL is invalid.");
      continue;
    }
    if (!validRef || url.protocol !== "https:" || url.hostname !== `${expected}.supabase.co` || url.port || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      add("PREVIEW_URL_MISMATCH", "Every preview database URL must name the isolated Supabase project, not production.");
    }
  }

  // Check BOTH aliases: an unused inherited production key must not remain in
  // the preview. JWT metadata checks are not signature or ownership verification.
  const keys = [env.SUPABASE_SECRET_KEY, env.SUPABASE_SERVICE_ROLE_KEY].map(value => value?.trim()).filter((value): value is string => Boolean(value));
  if (!keys.length) add("PREVIEW_KEY_MISSING", "A server key from the isolated Supabase project is required. Never copy the production key.");
  for (const key of keys) {
    if (key.startsWith("sb_secret_") && key.length >= 24) continue;
    let payload: {ref?: unknown; role?: unknown} | null = null;
    try {
      const parts = key.split(".");
      if (parts.length === 3) payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    } catch { /* Report a fixed message, never the credential or decoded content. */ }
    if (!payload || typeof payload !== "object" || payload.ref !== expected || payload.role !== "service_role" || payload.ref === HOUSEOS_PRODUCTION_DATABASE_REF) {
      add("PREVIEW_KEY_MISMATCH", "Preview server key is invalid or does not name the isolated project. Obtain its own server key securely.");
    }
  }
  for (const [name, value] of Object.entries(env)) {
    if (value?.trim() && (/^(CLOUDBEDS|PARROT|DIAMO|WHISTLE)_.*(KEY|TOKEN|SECRET)/.test(name) || name === "OPENAI_API_KEY")) {
      add("PREVIEW_LIVE_CREDENTIALS", "Live integration credentials are forbidden in this isolated preview. Use synthetic test sources instead.");
    }
  }
  return issues.filter((issue, index, all) => all.findIndex(other => other.code === issue.code) === index);
}

export function assertDeploymentBoundary(env: DeploymentEnvironment = process.env): void {
  const issues = deploymentBoundaryIssues(env);
  if (issues.length) throw new Error(issues.map(issue => `[${issue.code}] ${issue.message}`).join("\n"));
}

export function assertIntegrationSecretAccess(env: DeploymentEnvironment = process.env): void {
  assertDeploymentBoundary(env);
  if (isIsolatedDeployment(env)) throw new Error("Integration Vault access is disabled in isolated previews.");
}
