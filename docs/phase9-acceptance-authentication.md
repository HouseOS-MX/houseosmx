# Phase 9 acceptance authentication

## Incident diagnosis

The invalidated temporary acceptance PIN reached internal terminal output because it was entered through an automated terminal session. A secure-input prompt can hide characters from the local console while the surrounding PTY and automation transport still capture or echo submitted input. Terminal entry therefore does not satisfy the House OS non-echo requirement. The exposed fixture was invalidated before it authenticated and must remain invalid.

## Permanent isolated acceptance fixture set

House OS reuses exactly five named identities for Atlas acceptance: Owner, General Manager, Reception, Atlas-disabled Owner, and an ordinary unauthorized user. They exist only in isolated Supabase project `ibpervapzxpkpxhuownv` and are never copied to Production. Their names and roles are fixed in code so an acceptance run cannot grant a broader role.

The one-time provisioning or recovery page is available only when all of these server-side checks pass:

- Vercel-hosted deployment;
- `VERCEL_ENV=preview`;
- `VERCEL_TARGET_ENV=houseos-isolated-preview`;
- Supabase project reference `ibpervapzxpkpxhuownv`;
- build capability `HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED=true`;
- shared runtime control `acceptance-provisioning-v1.enabled=true`;
- authenticated Vercel deployment access for the isolated environment.

The build capability is necessary but insufficient. Close the shared runtime control immediately after opening the required browser session; the same immutable deployment must then return `404` without waiting for a redeploy. Any failed isolation check also returns `404`.

Each authorized run generates fresh four-digit PINs on the server, uses them only in process memory to establish the selected normal House OS session, and discards them. Source, environment configuration, fixtures, logs, reports, API responses, and the browser contain fixture names and lifecycle status, but never credential values.

## Non-echo procedure

1. Open the shared runtime control only in the designated isolated Supabase project. Visit `/acceptance-auth` through authenticated isolated Vercel deployment access.
2. Do not pass the credential through chat, terminal input, command arguments, environment variables, source files, fixtures, tool payloads, logs, screenshots, or acceptance artifacts.
3. Select one of the five fixed identities. The server creates or resets all five identities disabled, removes their sessions, generates credentials in memory, and establishes only the selected normal House OS session.
4. Close the runtime control immediately. Verify the provisioning route returns `404` on the same deployment before acceptance work proceeds.
5. Resume only after the application visibly confirms the required isolated role. Never read, export, copy, or report its cookie or token.
6. After each identity check, use normal logout. Logout disables that acceptance identity and removes every session.
7. At the end of the run, verify `/api/acceptance-auth/status` reports all five identities inactive and total sessions `0`, and verify authenticated access no longer succeeds.
8. Keep the disabled identities for the next authorized phase. Record only fixture types, isolated project identifier, roles, authorization results, disablement result, session count, and time.

Standard run sequence:

**open runtime control → select fixed identity → close runtime control → acceptance → normal logout → verify all disabled and sessions = 0**

Manual or terminal credential entry is not part of this process and is not an approved fallback.
