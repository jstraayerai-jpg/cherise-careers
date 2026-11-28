# API, webhooks and your assistant

Afterglow's own web app uses this API; anything it can do, a personal assistant can do
with a token. All routes are under `/api`, speak JSON, and answer errors as
`{ "error": { "code": "…", "message": "…" } }` with a message written for a person.

## Authentication

| Credential | How | Can do |
|---|---|---|
| Session cookie | Sign in through the app | Everything |
| **API token** `agl_api_…` | `Authorization: Bearer …` | Everything a session can |
| **Ingest token** `agl_ingest_…` | `Authorization: Bearer …` | Only `/api/ingest*` — it can add photographs and nothing else |

Create and revoke tokens in *Settings → Connect your photographs*. A token is shown once;
only its hash is stored.

## Adding photographs

```
POST /api/ingest
Authorization: Bearer agl_ingest_…
X-Afterglow-Source: shortcut | companion        (optional; labels where it came from)
Content-Type: multipart/form-data

file=@IMG_1234.HEIC            one or more parts named "file"
captured_at=2026-11-21T14:03:00Z   optional; used only if the file has no capture date
source_ref=…                   optional; your own reference
contributor=Dad's iPhone       optional; defaults to the token's contributor
```

Response:

```json
{ "results": [ { "filename": "IMG_1234.HEIC", "outcome": "stored", "id": "med_…", "message": "Added to your archive." } ],
  "stored": 1, "duplicates": 0, "rejected": 0 }
```

`outcome` is one of `stored`, `duplicate` (same bytes already present), `previously_deleted`
(you deleted it; it stays deleted), `attached_live` (the moving half of a Live Photo) or
`rejected`. Sending the same file twice is always safe.

- `POST /api/ingest/check` `{ "sha256": ["…"] }` → `{ "known": ["…"] }` — skip uploads the
  server already has.
- `GET /api/ingest/ping` — confirms a token works.

```
curl -H "Authorization: Bearer $TOKEN" -F file=@photo.jpg https://afterglow.example/api/ingest
```

## The weekly flow

| | |
|---|---|
| `GET /api/overview` | Where the week stands, counts, what needs attention |
| `GET /api/editions/current` | This week's edition: cards, curation with reasons, candidate photographs |
| `POST /api/editions/run` `{ "force": false }` | Prepare this week now → `{ jobId }`; poll `GET /api/jobs/:id` |
| `PATCH /api/editions/:id` `{ "weekNote": "…" }` | A note in the parent's words the writer may use |
| `POST /api/editions/:id/approve` `{ "recipientIds": ["…"] }` | Approve all cards, or only some. Creates orders. Idempotent. |
| `POST /api/editions/:id/skip` | Send nothing this week |
| `PUT /api/postcards/:id/design` | Replace a card's design (layout, photographs, crops, words) |
| `POST /api/postcards/:id/replace-photo` `{ "slot": 0, "mediaId": "…" }` | |
| `POST /api/postcards/:id/reshuffle` | A different layout for the same photographs |
| `POST /api/postcards/:id/rewrite` | Ask the writer again |
| `GET /api/postcards/:id/export?kind=pdf&spec=a6-self` | Print-ready file (`kind`: `pdf`, `front`, `back`) |

Approving through the API is subject to exactly the same guards as the button: consent,
budget, pause, the live-orders switch.

## Everything else

`GET /api/media` (filters: `sharing`, `favorite`, `kind`, `status`, `q`, `from`, `to`),
`PATCH /api/media/:id`, `POST /api/media/bulk`, `DELETE /api/media/:id`;
`GET|POST|PATCH|DELETE /api/recipients`; `GET /api/orders`, `POST /api/orders/:id/retry`,
`POST /api/orders/:id/cancel`; `GET /api/automation`, `POST /api/automation/pause`
`{ "paused": true }`; `GET /api/costs`; `GET /api/timeline`; `GET|POST|DELETE /api/milestones`;
`GET|PATCH /api/settings`; `GET /api/notices`; `GET /api/data/export`; `GET /api/health`.

Shapes are defined in [`shared/types.ts`](../shared/types.ts) and
[`web/src/api.ts`](../web/src/api.ts).

## Notifications out

Set these in *Settings → Notifications*. Outgoing messages carry a title, a sentence and a
link — never a photograph or an address.

- **Slack** — an incoming-webhook URL.
- **ntfy** — a topic URL such as `https://ntfy.sh/your-secret-topic`; the ntfy app gives
  you a push notification on your phone.
- **Webhook** — any HTTPS URL. Afterglow POSTs:

```json
{ "event": "edition.ready", "level": "success",
  "title": "Week 48's postcards are ready",
  "body": "2 postcards for Grandma and Farmor og Farfar · about 3.25 USD. A look takes half a minute.",
  "url": "https://afterglow.example/review",
  "data": { "editionId": "ed_…", "weekKey": "2026-W48", "postcards": 2, "estimateCents": 325, "currency": "USD" },
  "at": "2026-11-29T08:00:41.000Z" }
```

Events: `edition.ready`, `edition.empty`, `order.blocked`, `order.failed`, `order.delivered`,
`job.failed`.

Each request carries `X-Afterglow-Signature`: the hex HMAC-SHA256 of the raw body using the
signing secret shown in Settings. Verify it before acting:

```js
const ok = crypto.timingSafeEqual(
  Buffer.from(req.headers["x-afterglow-signature"], "hex"),
  crypto.createHmac("sha256", SECRET).update(rawBody).digest());
```

## An assistant that approves for you

The pieces exist: the `edition.ready` webhook tells the assistant a week is waiting;
`GET /api/editions/current` gives it the cards, the reasons and any warnings; and
`POST /api/editions/:id/approve` sends them. Whether to let software approve post about
your child is your decision — the built-in alternative is *automatic sending*
(Delivery & automation), which only sends cards that have no warnings, stays inside the
monthly limit and requires consent.
