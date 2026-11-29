# Common Ground

A private place for two parents to work out, write down and look after their
household and co-parenting agreements.

> Communicate, don't accumulate.

* **Build**: a guided workshop, one topic at a time. Review the proposal, talk
  it through, edit the wording, then each approve it separately. Or set it
  aside, or decline it.
* **Live**: the family handbook. The authoritative responsibility allocation
  and every agreement both people have approved, searchable and exportable.
* **Improve**: proposed amendments, topics set aside to revisit, reviews.

Nothing becomes an agreement on one person's say-so, and approved wording is
never edited in place. See [CLAUDE.md](CLAUDE.md) for how it is built.

## Run it locally

Needs Node 22+ and Docker.

```
npm install
npm run db:start
npm run db:env
npm run dev
```

Open http://127.0.0.1:5173. The first account created claims the instance;
everyone after that needs an invitation.

## Tests

```
npm test            # logic: parser, decision states, exports, backup
npm run test:db     # security and workflow against a real local Supabase
npm run test:e2e    # two parents, two browsers, end to end
```

## Going live

1. Create a Supabase project (the free tier is enough for two people).
2. Apply the database: `npx supabase link --project-ref <ref>` then
   `npx supabase db push`. This creates the tables, row-level security, the
   private photo bucket and the invite gate.
3. In the Supabase dashboard under Authentication: keep **Confirm email** on,
   set the **Site URL** to the address the app will be served from, and set
   the minimum password length to 10.
4. Build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the project's
   publishable key) and host the `dist/` folder anywhere static. Never put the
   service-role key in a `VITE_` variable.
5. Open the app and create your account straight away: the first account is
   the owner. Create the household, import the responsibility agreement,
   invite your co-parent by e-mail under **Household**.

## Privacy

Row-level security limits every table and every photograph to the two members
of the household. There is no analytics, no advertising, no third-party script
or font, and no public link to anything. Either person can download a complete
backup or ask for the data to be deleted at any time.

The family's own documents are deliberately **not** in this repository; see
[source-material/README.md](source-material/README.md).
