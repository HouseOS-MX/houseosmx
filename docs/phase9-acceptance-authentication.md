# Phase 9 acceptance authentication

## Incident diagnosis

The invalidated temporary acceptance PIN reached internal terminal output because it was entered through an automated terminal session. A secure-input prompt can hide characters from the local console while the surrounding PTY and automation transport still capture or echo submitted input. Terminal entry therefore does not satisfy the House OS non-echo requirement. The exposed fixture was invalidated before it authenticated and must remain invalid.

## Non-echo procedure

1. Create or reset an acceptance-only Owner or GM fixture only in the designated isolated Supabase project, through its normal administrative control and with the minimum required role. Never use or alter a human or Production credential.
2. Do not pass the credential through chat, terminal input, command arguments, environment variables, source files, fixtures, tool payloads, logs, screenshots, or acceptance artifacts.
3. Open the isolated House OS login page in the visible authenticated browser session and pause automation on the actual login form.
4. The human operator enters the temporary user code and PIN directly into the browser UI. Automation must not inspect the password/PIN field, browser autofill data, request body, or session storage.
5. Resume only after the application visibly confirms the authenticated isolated role. Use the resulting browser session without reading, exporting, copying, or reporting its cookie or token.
6. After acceptance evidence is captured, revoke or disable the temporary fixture through the isolated administrative control, remove its sessions, and verify through a fresh visible login attempt that it can no longer authenticate. The human performs any credential entry required for that check.
7. Record only the fixture type, isolated project identifier, granted role, authentication result, revocation result, and time. Record no credential or session value.

If direct browser entry is unavailable, hosted acceptance stops. Terminal-based credential entry is not an approved fallback.
