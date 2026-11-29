# My Kitchen

A personal recipe and shopping app for one person, installed on their iPhone
Home Screen. It lives in this folder and has nothing to do with the careers
page at the repository root.

The owner has ADHD and asked for something that removes thinking, not a system
to manage. **Simplicity is a product requirement.** Do not add features,
settings, confirmations or pop-ups unless asked. The explicitly excluded list
is: meal planning, pantry or freezer inventory, nutrition, cost tracking, AI,
Apple Reminders, profiles, analytics, social features, recipe editing screens.

## Adding or changing a recipe

Recipes are data. Edit `src/data/recipes.json` only — no code changes.

- **Copy the owner's measurements and instructions exactly.** Do not convert
  units, round, reword steps, or fill in anything they did not give (servings,
  time, quantities). Leave unknown fields out.
- `qty` and `unit` are separate strings, as written: `"qty": "1 1/2", "unit": "cups"`.
  Something like "a pinch" goes in `qty` with no `unit`.
- Preparation detail ("finely chopped") goes in `note`.
- Spice measurements go in `spices`, not `ingredients`.
- Give each ingredient a `dept` (see `DEPTS` in `src/lib/types.ts`) and a `pt`
  name in **European** Portuguese as it appears on a supermarket shelf in
  Portugal (natas, not creme de leite; ananás, not abacaxi).
- Use the same `name` for the same ingredient across recipes, so the shopping
  list can combine them.
- Photos go in `public/photos/`, referenced as `"photo": "photos/name.jpg"`.
  Keep them under about 300 KB; they are stored on the phone for offline use.
- Remove the `sample` recipes once real ones exist, if the owner agrees.

Then run `npm test` (it checks the recipe file) and `npm run build`.

## Things that are easy to break

- `src/lib/wakeLock.ts` is the reason the app exists. "Screen awake" may only
  be shown while a wake lock is really held. Keep `wakeLock.test.ts` passing.
- Every change to the shopping list is saved inside `store.update`. Do not move
  saving into an effect or a timer.
- Amounts are only added together when certain (`summarizeParts`). Never guess
  a unit conversion.
- The service worker (`sw/sw.js`) is filled in by `vite.config.ts` at build.

## Where it runs

- Code: this folder, on branch `claude/my-kitchen-recipe-app-oolfvq` (not on
  `main` unless it has since been merged).
- Hosting: Vercel project `my-kitchen`, Root Directory `my-kitchen`. The
  address the owner installed from is https://my-kitchen-delta-nine.vercel.app
  — keep it the same, because the Home Screen app is tied to it.
- A push alone does not update the live app while this is off `main`. After
  pushing, create a **production** deployment of the branch (Vercel:
  create deployment, `target: production`, git source = this repo and branch).
- The address is open to anyone who has it (the owner chose this on
  2026-11-29). Before adding real recipes, remind them once that recipe notes
  are readable by anyone with the link.
