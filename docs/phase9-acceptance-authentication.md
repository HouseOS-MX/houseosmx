# Phase 9 acceptance authentication

## Incident diagnosis

The invalidated temporary acceptance PIN reached internal terminal output because it was entered through an automated terminal session. A secure-input prompt can hide characters from the local console while the surrounding PTY and automation transport still capture or echo submitted input. Terminal entry therefore does not satisfy the House OS non-echo requirement. The exposed fixture was invalidated before it authenticated and must remain invalid.

## Permanent isolated acceptance fixture

House OS uses exactly one fixture named `Atlas Isolated Acceptance Owner` for Atlas acceptance. It exists only in isolated Supabase project `ibpervapzxpkpxhuownv` and is never copied to Production.

The one-time provisioning or recovery page is available only when all of these server-side checks pass:

- Vercel-hosted deployment;
- `VERCEL_ENV=preview`;
- `VERCEL_TARGET_ENV=houseos-isolated-preview`;
- Supabase project reference `ibpervapzxpkpxhuownv`;
- non-secret setup window `HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED=true`.

Close the setup window and redeploy the same commit immediately after provisioning. The page must return `404` when the window is closed or any isolation check fails.

The stable user code and PIN belong in Mario's password manager only. Source, environment configuration, fixtures, logs and reports may contain the fixture name and lifecycle status, but never its credential values.

## Non-echo procedure

1. Create or reset the single acceptance-only Owner only in the designated isolated Supabase project through `/acceptance-auth` while the isolated setup window is open. Never use or alter a human or Production credential.
2. Do not pass the credential through chat, terminal input, command arguments, environment variables, source files, fixtures, tool payloads, logs, screenshots, or acceptance artifacts.
3. Open the isolated House OS login page in the visible authenticated browser session and pause automation on the actual login form.
4. The human operator enters the temporary user code and PIN directly into the browser UI. Automation must not inspect the password/PIN field, browser autofill data, request body, or session storage.
5. Resume only after the application visibly confirms the authenticated isolated role. Use the resulting browser session without reading, exporting, copying, or reporting its cookie or token.
6. After acceptance evidence is captured, use normal logout. For this fixture, logout disables the user and removes every session. Verify `/api/acceptance-auth/status` reports `active:false` and `sessions:0`, and verify authenticated access no longer succeeds.
7. Keep the disabled fixture identity for the next authorized phase. Do not rotate the stable credential unless compromise is suspected.
8. Record only the fixture type, isolated project identifier, granted role, authentication result, disablement result, session count, and time. Record no credential or session value.

Standard run sequence:

**normal browser login (enables the verified fixture) → acceptance → normal logout (revokes sessions and disables the fixture)**

If direct browser entry is unavailable, hosted acceptance stops. Terminal-based credential entry is not an approved fallback.
