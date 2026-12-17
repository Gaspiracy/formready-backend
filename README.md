# FormReady form backend

Replaces FormSubmit for the contact form on https://formready.neocities.org.
Zero-dependency Node service: accepts the form POST (only from the FormReady
page), honeypot + rate-limit spam checks, emails the submission to
gaspiracymedia@protonmail.com via Resend, redirects back to the site with
`?sent=ok#contact` (or `?sent=error#contact`).

## Remaining setup (Nikker, ~5 minutes)

1. Sign up free at https://resend.com **using gaspiracymedia@protonmail.com**
   as the account email. This matters: Resend's shared sender
   (onboarding@resend.dev) can only deliver to the account owner's own
   address, which is exactly the Proton inbox we want. Free tier is
   3,000 emails/month — far more than this form will ever send.
2. In Resend: API Keys → Create API Key. Copy the key.
3. Deploy this folder as its own free Render web service (separate from the
   GaspiracyAI chatbot service; no keep-alive ping, so it sleeps when idle
   and uses almost none of the shared free hours). In the Render dashboard,
   set environment variable `RESEND_API_KEY` to the key from step 2.
   Never put the key in a file — render.yaml deliberately carries no value.
4. Once live at e.g. https://formready-backend.onrender.com, point the site
   form at it (see site-change.md) and send a test submission.

Note: free Render services sleep after ~15 idle minutes, so the first
submission after a quiet spell takes ~30–60 seconds while it wakes. The
submission still goes through; the visitor just waits on the redirect.

## Local test

`npm test` — 5 tests, email send mocked, no network, no real key needed.
