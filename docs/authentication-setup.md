# Authentication provider setup

Meeting Workspace supports three passwordless sign-in experiences:

- Google OAuth
- Email one-time password (six-digit code)
- A one-click email link sent in the same email as the code

The UI options are deliberately disabled by default. Existing email magic-link sign-in remains active until the Supabase provider and email-template configuration is complete.

## 1. Configure Google OAuth in Supabase

1. In Google Cloud Console, create an OAuth client ID of type **Web application**.
2. Add the Supabase callback URL below as an **Authorized redirect URI**:

   `https://nxkooahxizfbqgrsnvjd.supabase.co/auth/v1/callback`

3. In the Whisper Supabase project, open **Authentication → Sign In / Providers → Google**.
4. Enable Google and enter the Google OAuth client ID and client secret. Save.
5. In **Authentication → URL Configuration**, set the Site URL to:

   `https://transcribe.saurabhtiwariai.com`

6. Add the following Redirect URLs:
   - `https://transcribe.saurabhtiwariai.com`
   - `http://localhost:3000` (local development)
   - Add the exact Vercel preview origin only when testing OAuth on that preview.

Do not put the Google client secret in Vercel or in the browser. It belongs only in the Supabase Google provider configuration.

## 2. Configure email code and one-click link

Supabase uses the **Magic Link** email template for both email links and email OTPs. For this application, the template should contain `{{ .Token }}` (the six-digit code) and `{{ .TokenHash }}` (used to construct the application's one-click link).

Open **Authentication → Email Templates → Magic Link** and use a subject such as:

`Your Meeting Workspace sign-in code`

Use this HTML body:

```html
<h2>Sign in to Meeting Workspace</h2>
<p>Enter this six-digit code in the sign-in screen:</p>
<p style="font-size: 28px; font-weight: 700; letter-spacing: 6px;">{{ .Token }}</p>
<p>Or use the one-click sign-in link:</p>
<p>
  <a href="{{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=email">
    Sign in to Meeting Workspace
  </a>
</p>
<p>If you did not request this, you can ignore this email.</p>
```

If email confirmation is enabled for new sign-ups, configure **Confirm signup** to use the same code and token-hash link pattern. This ensures first-time users can complete registration through the same screen.

The app verifies a code with `verifyOtp({ email, token, type: "email" })`; the one-click URL verifies the token hash and then returns the user to the workspace.

## 3. Enable the UI after provider setup

In Vercel → **whisper-platform-web** → Settings → Environment Variables, add these public feature flags for the intended deployment environments:

| Variable | Value | Enables |
|---|---|---|
| `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` | `true` | Continue with Google |
| `NEXT_PUBLIC_EMAIL_OTP_ENABLED` | `true` | Six-digit code and one-click email link |

Set both for Preview when testing the M2 preview. After the feature branch is merged and the production deployment is ready, set them for Production too. Rebuild/redeploy after changing these variables because Next.js embeds `NEXT_PUBLIC_*` values at build time.

Until those flags are enabled, the current email magic-link sign-in remains the only visible method.

## 4. Acceptance checks

- Google sign-in returns to the custom domain and creates a Supabase session.
- An existing email user can request a code, verify it, and reach their own workspace.
- The one-click link in the same email opens the custom domain and signs the user in.
- A first-time user can complete signup if email confirmations are enabled.
- A new account cannot read another account's meetings, transcripts, notes, jobs, or private audio.
- A refresh on a trusted device retains the session; signing out removes it.
