import {describe, expect, it} from "vitest";
import {execFileSync} from "node:child_process";
import {assertDeploymentBoundary, assertIntegrationSecretAccess, deploymentBoundaryIssues, HOUSEOS_PRODUCTION_DATABASE_REF} from "@/config/deployment-boundary";

const preview = () => ({VERCEL: "1", VERCEL_ENV: "preview", HOUSEOS_PREVIEW_ISOLATED: "true", HOUSEOS_PREVIEW_SUPABASE_REF: "isolated-test-project", SUPABASE_URL: "https://isolated-test-project.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_synthetic_preview_only_12345"});
const jwt = (ref: string, role = "service_role") => ["synthetic", Buffer.from(JSON.stringify({ref, role})).toString("base64url"), "not-a-signature"].join(".");

describe("preview preflight cannot mistake configuration for release proof", () => {
  it("reports all missing configuration in one redacted result", () => {
    expect(deploymentBoundaryIssues({VERCEL: "1", VERCEL_ENV: "preview"}).map(x => x.code)).toEqual(["PREVIEW_NOT_ISOLATED", "PREVIEW_REFERENCE_INVALID", "PREVIEW_STORAGE_MISSING", "PREVIEW_KEY_MISSING"]);
  });
  it("requires a preview server key instead of allowing local-storage fallback", () => {
    expect(() => assertDeploymentBoundary({...preview(), SUPABASE_SECRET_KEY: ""})).toThrow(/PREVIEW_KEY_MISSING/);
  });
  it("accepts only matching service-role metadata in legacy keys", () => {
    expect(() => assertDeploymentBoundary({...preview(), SUPABASE_SECRET_KEY: "", SUPABASE_SERVICE_ROLE_KEY: jwt("isolated-test-project")})).not.toThrow();
    for (const key of [jwt(HOUSEOS_PRODUCTION_DATABASE_REF), jwt("other-project"), jwt("isolated-test-project", "anon"), "invalid-key"]) {
      expect(() => assertDeploymentBoundary({...preview(), SUPABASE_SECRET_KEY: "", SUPABASE_SERVICE_ROLE_KEY: key})).toThrow(/PREVIEW_KEY_MISMATCH/);
    }
  });
  it("rejects a production legacy key hidden behind a valid preferred alias", () => {
    expect(() => assertDeploymentBoundary({...preview(), SUPABASE_SERVICE_ROLE_KEY: jwt(HOUSEOS_PRODUCTION_DATABASE_REF)})).toThrow(/PREVIEW_KEY_MISMATCH/);
  });
  it("does not echo secrets, malformed URLs or their userinfo", () => {
    const marker = "CONFIDENTIAL_MARKER_NOT_FOR_LOGS";
    const result = deploymentBoundaryIssues({...preview(), SUPABASE_URL: `https://${marker}@evil.invalid`, SUPABASE_SECRET_KEY: marker, CLOUDBEDS_API_KEY: marker});
    expect(result.length).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toContain(marker);
    expect(JSON.stringify(result)).not.toContain("evil.invalid");
  });
  it("never reads inherited live integration tokens with suffixed names", () => {
    expect(() => assertDeploymentBoundary({...preview(), CLOUDBEDS_ACCESS_TOKEN_BACKUP: "synthetic"})).toThrow(/PREVIEW_LIVE_CREDENTIALS/);
  });
  it("does not trust a hosted environment with missing system variables", () => {
    expect(() => assertDeploymentBoundary({VERCEL: "1"})).toThrow(/HOST_ENV_UNDECLARED/);
    expect(() => assertDeploymentBoundary({VERCEL: "1", VERCEL_ENV: "typo"})).toThrow(/HOST_ENV_UNDECLARED/);
  });
  it("also isolates a custom nonproduction target and forbids Vault reads", () => {
    expect(() => assertDeploymentBoundary({VERCEL: "1", VERCEL_ENV: "production", VERCEL_TARGET_ENV: "staging"})).toThrow(/PREVIEW_NOT_ISOLATED/);
    expect(() => assertIntegrationSecretAccess({...preview(), VERCEL_TARGET_ENV: "staging"})).toThrow(/Vault/);
  });
  it("forbids local fixture switches on hosted preview and production", () => {
    expect(() => assertDeploymentBoundary({...preview(), HOUSEOS_E2E: "1"})).toThrow(/HOSTED_TEST_FIXTURES_FORBIDDEN/);
    expect(() => assertDeploymentBoundary({VERCEL: "1", VERCEL_ENV: "production", HOUSEOS_E2E: "1"})).toThrow(/HOSTED_TEST_FIXTURES_FORBIDDEN/);
    expect(() => assertDeploymentBoundary({HOUSEOS_E2E: "1"})).not.toThrow();
  });
  it("does not impose preview keys on the current production target", () => {
    expect(() => assertDeploymentBoundary({VERCEL: "1", VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production"})).not.toThrow();
    expect(() => assertDeploymentBoundary({})).not.toThrow();
  });
  it("CLI forces preview inspection even when passed production labels", () => {
    let result: {stdout: Buffer; status: number} | undefined;
    try {
      execFileSync(process.execPath, ["--experimental-strip-types", "scripts/audit/preview-preflight.mjs"], {
        env: {NODE_ENV: "test", PATH: process.env.PATH, VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production"}, stdio: "pipe",
      });
    } catch (error) { result = error as typeof result; }
    expect(result?.status).toBe(1);
    const output = JSON.parse(result!.stdout.toString());
    expect(output.configurationPassed).toBe(false);
    expect(output.productionChanged).toBe(false);
    expect(output.credentialsAuthenticated).toBe(false);
  });
});
