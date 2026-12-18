# Gym · gym.ezzini.me

A private workout tracker that installs on Android like a normal app. It works offline in the gym and syncs to your own Cloudflare account.

- **Today:** start the next day of your plan, or a free workout. Log every set with its exact weight and reps. Tick a set to start the rest timer, which vibrates when it ends. Each exercise shows last session's numbers.
- **Plan:** build plans day by day (sets, reps, target weight, rest), see the week at a glance, and check weekly sets per muscle.
- **Progress:** a calendar of training days, weekly volume, and per-exercise charts of estimated 1RM and heaviest set, plus the full set-by-set log and new personal records.
- **Body:** body-weight log with a chart, and progress photos by body part with side-by-side comparison. Settings and export are here too.
- **Coach:** AI that generates a plan from your goal, adjusts your plan from your logged progress, reviews your last 8 weeks, and answers questions. It reads a compact summary of your data.

Data is saved on the phone first (IndexedDB), then synced to Cloudflare D1. Photos go to a private R2 bucket. The whole site sits behind Cloudflare Access, so only you can open it.

```
public/        the app (index.html, app.js, app.css, exercises.js, sw.js, manifest, icons)
worker/        backend: /api/me, /api/sync, /api/photo/:id, /api/ai
schema.sql     D1 table
wrangler.jsonc Cloudflare settings
```

## Setup (about 10 minutes)

All commands run in this `gym` folder. Log in to Cloudflare first with `npx wrangler login`.

1. **Database and photo storage**
   ```
   npx wrangler d1 create ezzini-gym
   ```
   Copy the `database_id` it prints into `wrangler.jsonc`, then run:
   ```
   npx wrangler d1 execute ezzini-gym --remote --file=schema.sql
   npx wrangler r2 bucket create ezzini-gym-photos
   ```
2. **Lock it to you.** Open your existing Access application for ezzini.me (Zero Trust, then Access, then Applications) and add one more **Public DNS** destination: subdomain `gym`, domain `ezzini.me`, no path. It reuses the same email policy and the same AUD tag. Put that AUD tag and your team domain into `wrangler.jsonc` (`ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`).
3. **Deploy.** Run `npx wrangler deploy` here, or connect the repository in **Workers & Pages → Create → Import a repository**. Set the root directory to `gym`, the build command to `npm run build` and the deploy command to `npx wrangler deploy`. The `gym.ezzini.me` custom domain is attached automatically.
4. **Install on Android.** Open `https://gym.ezzini.me` in Chrome and sign in. Then open the ⋮ menu and choose **Add to home screen** (or **Install app**).

### AI coach

By default the coach uses **Workers AI** (Llama 3.3 70B) through the `AI` binding, with no extra key. The free daily allowance covers normal personal use. To use Claude instead, add a secret:

```
npx wrangler secret put ANTHROPIC_API_KEY
```

You can also set `CLAUDE_MODEL` in `vars` (the default is `claude-sonnet-5-5`) or `AI_MODEL` to pick another Workers AI model.

The coach gives training suggestions, not medical advice. If something hurts, check with a professional.

## Local development

Create a `.dev.vars` file containing `DEV_USER=saad.ezzini@gmail.com`. It is only honoured on localhost and is never deployed. Then run:

```
npx wrangler d1 execute ezzini-gym --local --file=schema.sql
npx wrangler dev
```

Open http://localhost:8787. Without the backend, for example when you open `public/index.html` directly, the app runs in **Local** mode: everything except sync and the coach works.

## Privacy

- Photos are never public. They are served only through `/api/photo/…` after the Access check.
- Deleting a photo in the app deletes it from R2 on the next sync.
- **Body → Export data** downloads every record as JSON. Photos are not included.
