# Shenzhen Waypoints

A map for bookmarking places to visit in Shenzhen — pin locations, attach
screenshots, write notes, and track travel time from the border checkpoint.
Places are stored in Supabase, so everyone with the site's URL sees the same
shared list, from any device.

## How it's built

This is a plain Next.js app (App Router). The map/pin/modal UI is the same
hand-written HTML/CSS/vanilla JS as the original prototype — the markup lives
in `app/markup.js` and the logic in `app/appLogic.js`, injected and run
client-side from `app/page.js`, rather than rewritten into React state, to
keep behavior identical to what was already tested.

- **Data storage:** places live in a Supabase Postgres table (`places`), and
  screenshots live in a public Supabase Storage bucket (`screenshots`).
  Nothing is stored per-browser anymore — add a place on your phone, see it
  immediately on your laptop.
- **Access:** open, no login. Anyone with your site's URL can add, edit, or
  delete places. That's a deliberate simplicity trade-off — see
  `supabase-setup.sql` if you ever want to lock writes to signed-in users
  instead.
- **Export/Import** still work: Export downloads the current shared list as a
  JSON backup; Import adds places from a backup file into the shared list
  (it never deletes or overwrites what's already there).
- **Locating a pin:** when adding or editing a place, click **Locate**. Order
  of attempts, each falling back to the next if it comes up empty:
  1. Coordinates read straight out of the pasted Baidu Maps link, when the
     link format carries them — instant, no lookup.
  2. Baidu's Geocoding API, if `BAIDU_MAPS_AK` is set — best for Chinese
     addresses and small POIs (shops, restaurants).
  3. OpenStreetMap's Nominatim — free, no key, used automatically if Baidu
     isn't configured or doesn't find a match.
  All three happen server-side in `app/api/geocode/route.js`. Geocoding isn't
  always pixel-perfect, especially for small/obscure spots — "Place it on the
  map instead" is always there as a fully manual fallback. Pins aren't
  draggable on the map itself (deliberately — see below); re-open Edit and
  use Locate again, or "place it on the map instead," to move one.

## One-time Supabase setup

1. Go to https://supabase.com, sign up (free), then **New Project**. Pick any
   name/region, set a database password (save it somewhere), and wait ~2
   minutes for it to finish provisioning.
2. Open **SQL Editor** in the left sidebar → **New query** → paste in the
   entire contents of `supabase-setup.sql` from this repo → **Run**. This
   creates the `places` table and the access policies.
3. Open **Storage** in the left sidebar → **New bucket** → name it exactly
   `screenshots` → toggle **Public bucket** ON → **Create bucket**.
   (The storage policies from step 2's SQL already cover this bucket.)
4. Open **Project Settings → API**. Copy the **Project URL** and the
   **anon public** key.
5. In this project folder, copy `.env.local.example` to `.env.local` and
   paste those two values in:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
   ```
   `.env.local` is gitignored — it never gets committed or pushed.
6. Restart `npm run dev` if it was already running.

Until step 5 is done, the site runs fine but shows "Not configured yet"
instead of the map data.

## Optional: Baidu Maps geocoding setup

Skip this if the free OpenStreetMap fallback is good enough for you — it
works out of the box, no setup. Add this if you want better matching for
Chinese addresses and small POIs. The free tier is generous for this app's
scale (5,000 requests/day; a personal trip list won't come close), and it
never auto-charges — going over the free quota just pauses Baidu lookups
(falling back to OpenStreetMap) until you actively choose to buy more.

1. Go to https://lbsyun.baidu.com/ and sign in with (or create) a Baidu
   account, top right.
2. The first time you create an application, it'll prompt you to complete
   **individual developer verification** (个人开发者认证) — name, email, and
   a phone number to receive an SMS code.
3. In the console, create a new application (创建应用). For the application
   type, choose **Server-side (服务端)** — this app calls Baidu from its own
   backend, not from the browser.
4. For the IP whitelist / verification method, choose **no restriction
   (不校验)**. That's fine here: this key is only ever read server-side
   (`process.env.BAIDU_MAPS_AK`, no `NEXT_PUBLIC_` prefix) and is never sent
   to the browser, so there's nothing for an IP allowlist to protect against.
5. Make sure the **Geocoding (正逆地理编码)** service is enabled for the
   application.
6. Copy the generated AK, and add it to `.env.local`:
   ```
   BAIDU_MAPS_AK=your-baidu-server-side-ak
   ```
7. Restart `npm run dev`.

Baidu's console UI changes from time to time — if a screen doesn't match
these steps, the setting you're after is whichever one identifies the
application as server-side/backend and enables the geocoding service.

## Run it locally

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

## Deploy to Vercel

**Option A — via GitHub (recommended):**
1. Push this folder to a new GitHub repo.
2. Go to https://vercel.com/new, import the repo, and click Deploy.
3. Before or after the first deploy, add the same env vars from
   `.env.local` under **Project Settings → Environment Variables** (the two
   Supabase ones are required; `BAIDU_MAPS_AK` only if you set it up), then
   redeploy. Vercel auto-detects Next.js — no other config needed.

**Option B — straight from your machine:**
```bash
npm install -g vercel
vercel
```
Follow the prompts (first run asks you to log in and link/create a project),
add the env vars when prompted (or later via `vercel env add`), then
`vercel --prod` to promote it to your production URL.

## Notes

- The map itself is a hand-drawn diagram of Shenzhen's real district
  boundaries, not a live Baidu Maps embed — the Baidu API here is used only
  for geocoding (address → coordinates), not for rendering tiles.
- Screenshots are resized/compressed client-side before upload (long side
  capped at 1100px, JPEG quality 0.75) to keep storage and load times
  reasonable.
- The anon key is meant to be public/embedded in client code — Supabase's
  Row Level Security policies (in `supabase-setup.sql`), not secrecy of the
  key, are what control access.
