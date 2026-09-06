# House OS — isolated Preview and controlled release

**Disposition: setup and release runbook, not evidence that the hosted setup is complete.**

The application is currently restricted to Apapacho. A Vercel Preview must not use the production database or live integration credentials. A green GitHub test job, successful configuration check, or green Preview build is not permission to promote an incomplete audit candidate.

## Evidence at this checkpoint

The recovered source at `7c2624b44643d57cdcb75cc4e0e23801a66997bc` matches Git tree `a3414a453fe3736bd80200030dd9492b0d02c504`. Its unmodified local suite passed 488 tests across 87 files. Source snapshots are now retained for each audit-branch push, with commit, tree and checksum, for seven days; Git commits remain the durable history.

The unmodified application was built locally with `VERCEL_ENV=preview` and missing isolation settings. It failed before compilation with `Preview access requires explicit isolated storage configuration.` This reproduces a plausible cause of the recent red Previews, not a substitute for their actual hosted logs. Direct Vercel project/log retrieval still returned 404 at this checkpoint.

The connected Supabase inventory exposed only the existing production project and no development branches. No separate hosted test database was created, no paid branch was provisioned, and no production migration or promotion was performed.

## Provisioning approval and target

Before creating a paid Supabase branch or project, ask the owner which organization to use, retrieve that organization's actual quote, and obtain the required cost confirmation. Prefer a temporary, schema-only test branch with its own project reference and API credentials. Do not copy production rows, users, evidence, secrets, or Vault contents.

Known identifiers, not credentials:

- Existing Vercel team: `team_SuMF1Sp15LMmK8dKUszRVnec`.
- Existing Vercel project: `prj_BsRFYlSb3PxMUH1L099rxprRgjBR` (`houseosmx`).
- Audit Git branch: `audit/canonical-architecture-v1`.
- Production Supabase reference to **forbid in Preview**: `ovpcjlrafcvqiholopfd`.
- Current single-property identifier: `8335835769864192`.

The current Vercel connector offers project/log reads but no environment-variable write or explicit promotion action. Its project reads also currently return 404. Do not pretend an argumentless deployment action can target and promote this particular existing project. Until authorized access is restored, a project administrator must perform the Preview-only dashboard configuration below. Do not request secret values in chat or embed them in GitHub.

## Preview-only environment configuration

Configure the existing Vercel project for the audit branch, not the Production target. Review both inherited Preview variables and branch-specific overrides.

| Variable | Required Preview value |
|---|---|
| `HOUSEOS_PREVIEW_ISOLATED` | `true` |
| `HOUSEOS_PREVIEW_SUPABASE_REF` | The newly created **test** project's actual reference |
| `SUPABASE_URL` | `https://<test-project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_URL` | Unset if unused, or the exact same **test** URL; never the production URL |
| `SUPABASE_SECRET_KEY` | The **test** project's server-only secret key, entered through a secure variable field |
| `SUPABASE_SERVICE_ROLE_KEY` | Unset when using the preferred secret key; otherwise the **test** project's legacy service-role key only |
| `HOUSEOS_REQUIRE_MANAGED_DB` | `true` |
| `HOUSEOS_PROPERTY_ID`, `CLOUDBEDS_PROPERTY_ID` | Unset or the existing single-property identifier; this is not live-source authorization |
| `HOUSEOS_BOOTSTRAP_TOKEN` | A unique Preview-only setup secret for the initial synthetic administrator |

Keep live Cloudbeds, Parrot, Diamo, Whistle and OpenAI credentials out of Preview. Preserve their Production values; change target scoping, not the underlying production secrets. Review team-level inheritance as well as project/branch values. Do not manually set `VERCEL_ENV=production` to evade the guard. Keep `HOUSEOS_E2E` off on hosted deployments; it is a local test switch, not a hosted data integration.

For legacy Supabase keys, the guard checks role/project metadata. This is NOT signature validation or proof of ownership. Modern opaque keys cannot be assigned to a project by decoding them. Verify key provenance in the actual test project before use. Never infer isolation from a boolean flag or from a plausible-looking hostname.

## Read-only diagnosis

With Preview variables loaded securely in a trusted shell and the project's locked dependencies installed, run:

```sh
npm run check:preview
```

The command intentionally always checks Preview, even if a shell claims to be Production. It opens no network connections, changes no files or configuration, and prints fixed diagnostic codes/messages rather than variable values. A nonzero exit reports every detected setup gap together. A zero exit means only that configuration syntax and known boundaries passed; the report explicitly keeps credential authentication and schema verification false.

CI runs negative configuration tests and compiles with deliberately synthetic configuration in a separate job. That job does not create a real Supabase project and does not certify a hosted Preview. Do not copy its fake credentials or project reference into Vercel.

## Test database, schema and source safety

Inventory the branch's actual migration history before applying anything. The candidate depends on migrations 0017 (first-write and identity protection), 0018 (atomic shared commands/events), and 0019 (account commands/sessions). Apply them to the **test** database only after checking prerequisites and existing deployed migration lineage. Do not replay unrelated historical migrations blindly.

Inspect scheduled jobs, edge functions and integration-secret readers: copied schema must not trigger production webhooks or morning-cycle jobs. Use synthetic records only, and a private evidence bucket belonging to the test project. Missing PMS/POS data must remain explicitly unavailable. Hosted E2E fixture routes stay disabled. Bootstrapping the synthetic administrator requires the Preview setup token; do not weaken its API to make setup easier.

After configuration, create a fresh Preview deployment. Existing deployments do not acquire changed environment variables automatically. Retrieve the actual build log and match the commit SHA. Complete authenticated smoke tests using separate synthetic submitter and verifier accounts, negative-permission cases, durable work/history checks, and migration/recovery rehearsal.

## Production release gate — all required

1. Reconcile every P0/P1 finding to the exact release code. Record tested fixes, actual enforced containment and unresolved blockers separately. The original register is not automatically closed by newer commits.
2. Confirm the SHA actually serving `houseosmx.vercel.app`, the configured Production branch and environment, and an authorized deployment/rollback path. Do not infer this from a GitHub Vercel status.
3. Confirm backup availability and rehearse recovery on isolated data. Retain migration checksums and verify backward compatibility with the currently serving app before scheduling live DDL.
4. Pass exact-head unit/type/build/browser and PostgreSQL gates plus the hosted isolated Preview checks. Resolve necessary operating decisions; do not silently invent write-off or emergency READY authority.
5. In one controlled release window, apply approved migrations and release the tested app, verify the real domain's SHA and authenticated smoke tests, and observe runtime errors. Keep original records and preserve an evidence-backed rollback path.

The audit remains open until these gates are satisfied. A disabled unsafe action counts as containment only when it is enforced and tested; documentation alone is not containment.

## Platform references

- Vercel environment and branch-variable scoping: https://vercel.com/docs/environment-variables
- Vercel environments and production promotion distinction: https://vercel.com/docs/deployments/environments
- Supabase separate branch environments: https://supabase.com/docs/guides/deployment/branching
- Supabase usage-based branch pricing: https://supabase.com/docs/guides/platform/manage-your-usage/branching
