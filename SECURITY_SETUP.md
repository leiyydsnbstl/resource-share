# Security hardening deployment notes

This PR changes the authentication and Turnstile server-side configuration. Complete these steps before deploying the PR to production.

## Required Cloudflare Pages secrets

In the Pages project, open **Settings → Variables and Secrets** and add both secrets to **Production**. Also add them to **Preview** if you intend to test login and downloads on a PR preview deployment. For preview Turnstile tests, ensure the widget permits the preview hostname.

- `AUTH_TOKEN_SECRET`: a newly generated, high-entropy random secret with at least 32 characters. Do not reuse an API key or password.
- `TURNSTILE_SECRET_KEY`: the newly rotated Turnstile **secret key** from the Cloudflare Turnstile widget.

Do not put either value in this repository, HTML, client-side JavaScript, or GitHub commits. The Turnstile **site key** remains public and belongs in the browser; the secret key belongs only in the Pages secret binding.

The old Turnstile secret was present in repository source. Treat it as compromised and rotate it in Cloudflare. Merely moving the old value into a secret setting is not sufficient.

## Existing accounts and administrator access

- Existing SHA-256 password hashes are upgraded to salted PBKDF2-SHA-256 automatically after the user's next successful login. No D1 schema migration is required.
- New registrations are always ordinary users. The previous public email-address shortcut that assigned administrator status has been removed.
- The public resources API no longer returns download URLs to anonymous visitors. Signed-in users receive URLs only with a valid signed session; guests receive a specific URL only after the server verifies a Turnstile token.
- Existing D1 rows with `is_admin = 1` remain administrators. Confirm that the intended owner account already has this value before deploying.
- If administrator access needs to be granted, do it manually in the Cloudflare D1 console for the exact trusted account, for example:

```sql
UPDATE users SET is_admin = 1 WHERE email = 'your-verified-email@example.com';
```

Do not grant administrator status based only on an email address submitted during public registration.

## Session behavior

The new signed tokens expire after 12 hours. Existing unsigned tokens are intentionally rejected, so users (including the administrator) must sign in again after deployment. The login endpoint will return a configuration error until `AUTH_TOKEN_SECRET` is set.

## Scope and checks

This PR changes only authentication, administrator resource handling, Turnstile verification, and this deployment note. It does not change the AI evolution workflow, agent, schedule, branch selection, PR stacking, or integration process.

Before production deployment, test registration, login, legacy-password upgrade, normal-user denial from administrator APIs, administrator resource creation/deletion, and Turnstile verification on a preview deployment. Configure Cloudflare rate limiting for login and registration endpoints as a separate dashboard-level control.


## Email OTP registration (this PR)

The registration flow now requires both a verified email address and a fresh hCaptcha response. Before testing the preview, configure these **Preview-only** Cloudflare Pages variables:

- `RESEND_API_KEY`: Resend API key stored as a secret.
- `RESEND_FROM_EMAIL`: sender identity on a domain verified in Resend, for example `ResourceHub <no-reply@your-verified-domain.example>`. Replace this example with your actual verified sender.

Keep these values out of source control. Do not configure Production until the preview has been tested and the change is approved for release.

Apply `migrations/0002_email_verifications.sql` to the **Preview D1 database bound as `DB`** before testing. Do not apply it to Production as part of preview setup. If Preview currently shares the Production D1 database, stop and create/configure a separate Preview database first.

The email code is valid for 10 minutes, may be resent after 60 seconds, and allows up to five incorrect attempts. The server stores only an HMAC digest of the code. hCaptcha is required both when requesting the email and when submitting registration.
