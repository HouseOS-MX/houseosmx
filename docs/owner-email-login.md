# Owner 1 email sign-in

This optional login is disabled when the server settings are absent. Deployment alone does not provision anyone. Leave all settings unset until the recipient and activation are approved. Do not copy production settings into tests, preview environments, pull requests or logs.

## Choose a sign-in method

When email access is configured, a fresh visit opens **Management**. Use **Staff** for a two-digit user code and four-digit PIN. Tap **Management** to switch back. Switching clears the form and does not change anyone's permissions. Only the designated Owner account can sign in by email. Anyone able to read its inbox could use the password reset link.

After two hours of inactivity the sign-out reload opens the method used by the expired session. A manager signing in by code returns to Staff. Only the method is remembered for that reload. The dedicated Time Clock remains exempt. A password setup link takes precedence over the return to Staff.

Without email settings the keypad remains available. First-owner bootstrap is unchanged.

## Prepare one invitation

Use the managed House OS deployment and configure the following private server settings once authorized.

- HOUSEOS_OWNER_EMAIL holds the confirmed individual mailbox. It is independent of People contact details.
- HOUSEOS_OWNER_EMAIL_ID holds a fresh UUID v4 generated for this login. Never reuse an existing user ID.
- HOUSEOS_OWNER_LINK_KEY holds 32 cryptographically random bytes in lowercase hexadecimal. It binds the login and signs links. Keep it stable. Changing the key, UUID or mailbox requires a controlled re-enrollment.
- HOUSEOS_RESEND_KEY holds a send-only Resend key. HOUSEOS_MAIL_FROM is a verified sender. Disable click tracking on the sender domain and check that the mail client preserves URL fragments.

The link destination is fixed to the House OS production app. Use a disposable mailbox and synthetic transport in local tests. Never send live links from a test.

## Send and verify

1. An existing authorized Owner opens People and checks the recipient before choosing **Send setup link**. The account is created inactive. The existing permission checks and audit run before delivery. A reserved internal two-digit identifier supports existing session and rate-limit systems. It cannot authenticate with a PIN.
2. The recipient opens the link in a signed-out browser and chooses a password of at least 15 characters. Links expire within 30 minutes. Successful use invalidates all links for the old credential. No login is created by merely opening a link.
3. The recipient signs in with email, refreshes and verifies Owner access. A separate staff user verifies that normal code and PIN sign-in still works and that they cannot send invitations.
4. **Forgot password?** sends only to the configured mailbox for a pending or active account. Delivery requests within one ten-minute window are deduplicated. A password change invalidates prior sessions. Provider acceptance alone does not establish inbox delivery.
5. If assignment or audit fails, reconcile the inactive record before proceeding. Never add a second login or reset a PIN to repair a failed invitation. Suspending an active email account blocks password recovery. Remove the email configuration to disable this method, and review access before restoring it.
