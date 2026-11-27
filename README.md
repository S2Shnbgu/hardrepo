# Hardware Engineering Directory (Private Next.js + Supabase Starter)

## Quick Start

1. Copy `.env.local.example` to `.env.local` and fill in your Supabase URL and Publishable Key.
2. Create the `hardware_sites` table with Row-Level Security enabled and a private `site-screenshots` storage bucket (with an RLS policy allowing `auth.uid()::text = (storage.foldername(name))[1]` on `storage.objects` so signed URLs work for your account).
3. Disable public signups in Supabase Authentication -> Providers -> Email after creating your own account.
4. Run locally:

```bash
npm install
npm run dev
```

5. Deploy to Vercel and add the same environment variables in Vercel Project Settings.

## Screenshot worker

The worker captures up to 20 hardware sites that do not yet have a screenshot, then uploads optimized JPEGs to the configured private bucket and updates each row. It requires a Supabase service-role/secret key because it runs outside the signed-in browser session. Add `SUPABASE_SERVICE_ROLE_KEY` to `.env.local` only; never expose it with a `NEXT_PUBLIC_` variable or commit it.

Install the worker dependencies and Chromium, then run it from the project root:

```powershell
npm install --no-save playwright sharp
npx playwright install chromium
node scripts/screenshot_worker.mjs
```

Use `node scripts/screenshot_worker.mjs --all` to recapture existing screenshots or `--limit N` to change the batch size (maximum 100). The worker only allows HTTP(S) URLs that resolve to public IP addresses.
