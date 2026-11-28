# From here to a postcard in your mother's letterbox

A short checklist. Steps 1–4 work today with nothing but this repository. Steps 5–8 need
accounts that only you can create. Budget about an hour, most of it waiting for sign-ups.

## Part one — see it working (10 minutes, no accounts)

- [ ] **1. Run it.** On your MacBook, in the `afterglow` folder:
  ```
  npm install
  npm run dev
  ```
  Open <http://localhost:5173>.
- [ ] **2. Look around the demonstration.** Choose *Explore the demonstration*. It is an
  invented family with illustrated "photographs" and nine weeks of history. Open *This
  week*, turn the card over, approve it. Nothing is printed — every order there is simulated.
- [ ] **3. Create your household.** Leave the demonstration, choose *Set up your household*,
  add Noah's name and birthday.
- [ ] **4. Make your first card with real photographs — still simulated.**
  - *Recipients* → add your mother (her name as Noah would say it, the name for the
    envelope, her Florida address, English, weekly).
  - *Memory inbox* → *Add photographs* → pick five or six from this week and choose
    *These may go on postcards*. (On your iPhone, open the same address on your home Wi-Fi
    to pick straight from Photos.)
  - *This week* → *Prepare this week now*. In under a minute a card is waiting. Edit the
    message if you like, then *Approve and send*. It is simulated; you are checking that you
    like what Afterglow makes.
  - *Postcard studio* → *Print files* downloads the print-ready PDF, if you want to hold one.

## Part two — make it real (about 45 minutes)

- [ ] **5. Turn on the AI curator** *(optional, recommended)*. Create an API key at
  <https://platform.claude.com>, put it in `.env` as `ANTHROPIC_API_KEY=…`, restart, and in
  *Settings → Privacy & consent* choose Anthropic. Expect a few cents a week. Without it
  Afterglow still works — it just can't see what is in a photograph, so it ranks by your
  favourites and notes and writes a plainer message.
- [ ] **6. Open a Lob account** at <https://www.lob.com> (Developer plan, no monthly fee).
  Copy the **test** secret key (it starts `test_`) into `.env` as `LOB_API_KEY=…` and restart.
  > If Lob will not open an account for an individual outside the US, stop here and tell
  > Claude Code: the alternatives (Stannp US, thanks.io) are researched but not built.
- [ ] **7. Rehearse with Lob's test mode.**
  - *Settings → Privacy & consent* → confirm parental consent. Nothing goes to any printer,
    even a test one, without it.
  - *Settings → Printing & post* → United States → **Lob**.
  - *This week* → *Start the week over* (or wait for Sunday) → approve. The order is tagged
    *Printer test · not mailed*.
  - Log in to Lob's dashboard, open the test postcard and **look at the proof PDF**. Check
    two things: nothing important is cut off at the edges, and your message does not run
    into the address area on the back. If either is wrong, do not go live — tell Claude Code
    what you see.
- [ ] **8. Send the first real one.**
  - In Lob, add a payment card and copy the **live** key (`live_…`).
  - In `.env`: `LOB_API_KEY=live_…` and `AFTERGLOW_ALLOW_LIVE_ORDERS=true`. Restart.
  - *Delivery & automation* → set a monthly spending limit you are comfortable with
    (€10 covers a US card every week with room to spare).
  - *This week* → approve. This time the button asks *Send real post?* and shows the price
    (about $0.91). Confirm.
  - The order is tagged *Real post*. It should reach Florida in roughly 7–11 days. You have
    about five minutes to cancel from *Delivery & automation* if you change your mind.

## Part three — stop thinking about it

- [ ] **9. Let photographs arrive by themselves.** In Photos, make an album called
  **Afterglow**. Adding a photograph to it is the whole gesture: "this one may be shared".
  Then follow [`APPLE_PHOTOS.md`](APPLE_PHOTOS.md) to set up either the Mac companion or the
  iPhone Shortcut.
- [ ] **10. Keep it running.** On your Mac it only works while the Mac is awake. To have it
  run every Sunday regardless, put it on a small always-on server —
  [`DEPLOYMENT.md`](DEPLOYMENT.md) (about €5 a month, or a spare computer at home).
- [ ] **11. Get the Sunday nudge.** *Settings → Notifications*: add an
  [ntfy](https://ntfy.sh) topic for a phone notification, or a Slack webhook. Sunday at
  08:00 Lisbon time you get "This week's postcards are ready" with a link. Thirty seconds.
- [ ] **12. Denmark.** Add your parents as a recipient (Danish, weekly). Until an EU printer
  is added, the working route is Lob international: add a **US return address** in
  *Settings → Printing & post* (Lob requires one — your mother's, with her permission) and
  route Denmark to Lob. Read the Denmark section of [`FULFILLMENT.md`](FULFILLMENT.md) first:
  delivery there is currently slow and occasionally unreliable, and nobody can change that
  from here.

## If something goes wrong

- A red line on *Home* or a number on *Delivery & automation* means something needs you.
  Each failure says what happened and has a *Try again*.
- *Pause everything* on *Delivery & automation* stops the weekly run and all outgoing post
  at once.
- Nothing is ever sent twice: one card per person per week is enforced by the database.
