# My Kitchen

A small personal app for the iPhone Home Screen: pick a recipe, build the
shopping list in a few taps, shop with the screen kept awake, then cook from
the same app. No account, no server, works offline.

## Put it on your iPhone

1. Open the app's web address in **Safari** (not Chrome).
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open **My Kitchen** from the Home Screen icon from then on.

Keeping the screen awake needs **iOS 18.4 or later** and only works reliably
from the Home Screen icon. Lists made in Safari do not carry over to the
Home Screen app — they are stored separately by iOS.

## Check that the screen really stays awake

Do this once, on the phone, from the Home Screen icon:

1. Open a recipe → **Make this tonight** → **Add to shopping list**.
2. The pill at the top right should read **Screen awake** with a solid dot.
3. Put the phone down for longer than your Auto-Lock time
   (Settings → Display & Brightness → Auto-Lock). The screen should stay on.
4. Switch to another app and come back. The pill should return to
   **Screen awake** by itself within a second.
5. Turn on **Low Power Mode** and repeat. If iOS refuses, the pill turns amber
   and reads **Tap to keep awake**; it never claims to be awake when it is not.
6. Go back to **Recipes**. The screen should lock normally again.

The pill is also the switch: tap it to let the screen lock, tap again to keep
it awake.

## Adding or changing recipes

Recipes live in one file: [`src/data/recipes.json`](src/data/recipes.json).
The easiest way is to hand a recipe to Claude Code and say "add this to My
Kitchen" — the rules it follows are in [`CLAUDE.md`](CLAUDE.md). The shape is:

```json
{
  "id": "moms-lasagne",
  "name": "Mum's Lasagne",
  "photo": "photos/lasagne.jpg",
  "servings": "6",
  "time": "1 h 30 min",
  "ingredients": [
    { "name": "Minced beef", "qty": "500", "unit": "g", "pt": "carne picada de novilho", "dept": "meat" },
    { "name": "Onion", "qty": "1", "note": "finely chopped", "pt": "cebola", "dept": "produce" }
  ],
  "spices": [
    { "name": "Dried oregano", "qty": "2", "unit": "tsp", "pt": "orégãos secos", "dept": "spices" }
  ],
  "steps": ["First step.", "Second step."],
  "notes": "Better the next day."
}
```

Everything except `id`, `name`, `ingredients` and `steps` is optional — leave
out what you do not know. Departments: `produce`, `bakery`, `meat`, `dairy`,
`pantry`, `spices`, `frozen`, `drinks`, `household`, `other`. Photos go in
`public/photos/`.

`pantryStaples` at the top of the file is the starting list of things you
always have. Your own choices, made with the **Staple** button, are remembered
on the phone and win over it.

## Backups

Recipes are part of the app, so they cannot be lost from the phone. The
shopping list and your pantry staples are stored on the phone only. On the
Recipes screen, **Save a backup** writes them to a file (save it to Files /
iCloud Drive) and **Restore** reads one back.

## Privacy

The app has no accounts and sends nothing anywhere: no analytics, no tracking,
and your shopping list never leaves the phone.

The recipes are different. They are built into the app, so **anyone who has
the web address can read them**, including your personal notes. An address
nobody has been told about is unlisted, not private. The app asks search
engines not to index it, which is a polite request rather than a lock. So:

- Do not put anything in a recipe note that you would mind a stranger reading.
- If recipes must be truly private, the site has to sit behind a login (for
  example Cloudflare Access, or paid password protection on Vercel). That adds
  a sign-in step on the phone now and then, so it is not set up by default.
- If this repository is public on GitHub, the recipe file is public there too.

## Working on it

```sh
npm install
npm run dev      # local preview
npm test         # shopping list, ingredient selection, wake lock, recipe file
npm run build    # production build in dist/
```

It is a static site: build it and host the `dist/` folder anywhere that
serves HTTPS (HTTPS is required for installing, offline use and the wake
lock). On Vercel, set the project's Root Directory to `my-kitchen`; the
framework is detected as Vite and nothing else needs configuring.

After a new version is deployed, the installed app picks it up the next time
it is opened with a connection (occasionally the time after that).
