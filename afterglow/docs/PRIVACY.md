# Privacy and safety

Afterglow holds photographs of a child, a family's private memories and home addresses.
Privacy is a product requirement, not a setting. This page says what the software does,
what it deliberately does not do, and what still needs a lawyer before anyone but the
owner's own household uses it.

## What is built

**Private by default**
- There are no public URLs. Every photograph, thumbnail, video and print file is served
  by an authenticated route (`/api/media/:id/file/…`) scoped to the signed-in household.
- The server sends `X-Robots-Tag: noindex, nofollow, noarchive`, `Referrer-Policy:
  no-referrer` and `X-Frame-Options: DENY` on every response.
- Files are stored on the server's own disk with owner-only permissions, in a directory
  the web server never serves directly.
- Nothing in the timeline can be shared by link. There is no sharing feature to misconfigure.

**Explicit sharing eligibility**
- Every photograph is in exactly one state: **private** (archive only), **may be shared**
  (eligible for postcards) or **on hold** (flagged; a person must decide).
- Photographs uploaded by hand are private unless you say otherwise. Photographs arriving
  from your "Afterglow" album are eligible — adding to that album is the explicit gesture.
  Both defaults are editable per source.
- Videos are never eligible.
- A photograph can be hidden from a specific recipient ("don't send to…").
- At approval, every photograph on a card is re-checked. If you made one private after the
  card was drafted, that card is not sent.

**Parental consent**
- Nothing is sent to a real printer — test or live — until a parent records consent in
  Settings. Consent is timestamped with who gave it, can be withdrawn, and withdrawing it
  also switches off automatic sending. The simulated printer needs no consent because
  nothing leaves the machine.

**Sensitive photographs — not left to AI alone**
- The vision prompt asks the model to flag bath time, undress, anything medical, distress,
  other people's identifiable children and documents. A flag moves the photograph to
  *on hold* with the reason shown. **A flag never clears itself and the model never
  approves anything**: only a parent can release a held photograph.
- If the AI provider declines to look at a photograph, it is held too (fail closed).
- The safeguards that do not depend on AI: eligibility is opt-in (the album), and every
  card is seen by a parent before it is sent unless they have deliberately turned on
  automatic sending.

**What an AI provider sees**
- Only when a key is configured and you have chosen it in Settings.
- Only photographs marked *may be shared*. Private and held photographs are never sent.
- Only a small JPEG (512 px by default, configurable 256–1024), re-encoded with **no
  metadata**: no location, no device, no timestamps. Never the original.
- Each photograph is analysed once and the result cached; it is not re-sent weekly.
- The message writer receives text only: the descriptions, your notes, confirmed
  milestones, the child's first name and age in months, and how each recipient is
  addressed. It does not receive postal addresses or surnames.
- You can set the scope to "send nothing" at any time; Afterglow then curates without AI.

**What a printer sees**
- The two sides of one card as flat images, and the recipient's name and address (plus a
  return address if you set one). Nothing else.

**Metadata**
- Originals are kept untouched in the archive (so you still own the real file).
- Every derivative — thumbnails, screen images, AI thumbnails and print files — is
  re-encoded without EXIF/GPS. Location is not even read from the original unless you
  switch on "keep location data", and it is never placed in an outgoing file either way.

**Accounts and access**
- One owner account; passphrase hashed with scrypt; sessions are random tokens in an
  HttpOnly, SameSite=Lax cookie (Secure when served over HTTPS); login is rate-limited.
- Ingest tokens (for the Mac companion or an iPhone Shortcut) can **only add photographs**.
  A leaked Shortcut token cannot read a single image or setting. Tokens are stored hashed,
  shown once, and can be revoked.
- State-changing requests from a browser must come from the app's own origin.
- Provider API keys live only in the server's environment. They are never stored in the
  database, sent to the browser or written to logs. Webhook URLs are masked in the UI.

**Your data**
- *Download everything*: a zip with every original, every print-ready postcard PDF and a
  JSON file of all records.
- *Delete everything*: removes all files and records for the household after you type a
  confirmation phrase.
- Deleting a single photograph removes every stored copy. A hash-only tombstone remains so
  that an automatic sync cannot bring it back.
- An audit log records consent changes, approvals, orders, token creation, exports and
  deletions.

**The demonstration**
- Lives in a separate household with illustrated, invented content. It cannot call an AI
  or a printer, and ingest tokens are refused there.

## What is not built

- Encryption at rest beyond what the host's disk provides. Use an encrypted volume.
- Two-factor authentication, multiple users or roles within a household.
- Automatic retention limits (for example, deleting AI analyses after N months).
- Face recognition or per-person consent (for other people who appear in photographs).
- A way for a recipient to opt out by themselves.

## GDPR: where this stands, and what needs legal review before commercialisation

For one household running it for its own family, this is largely the *household exemption*
(GDPR Art. 2(2)(c)): purely personal activity. That changes the moment Afterglow is offered
to others. Before then, have a lawyer look at:

1. **Controller / processor roles.** A hosted Afterglow would be a processor for each
   family (the controller). That needs a DPA with customers and with each sub-processor
   (AI provider, printers, hosting).
2. **Children's data.** Photographs of children are not a special category in themselves,
   but children merit specific protection (Recital 38), and regulators treat large-scale
   processing of children's images as high risk. A **DPIA** (Art. 35) is almost certainly
   required. Parental consent capture, as built, is a starting point, not a legal basis
   analysis.
3. **Biometric data.** Afterglow does no face recognition. Adding it would create Art. 9
   special-category processing. Decide deliberately.
4. **International transfers.** Anthropic and Lob process in the US. That needs a transfer
   mechanism (Data Privacy Framework certification or SCCs) and a transfer impact
   assessment. An EU printer and an EU-hosted model would reduce this.
5. **AI provider retention.** Confirm the provider's retention and training terms for API
   data in writing; choose zero-retention terms where available.
6. **Recipients are data subjects too.** A grandmother's name and address are personal
   data. A commercial service needs a basis for holding them (legitimate interest of the
   sender is the likely one) and a notice.
7. **Other people in photographs** (other children at a playgroup, hotel guests in the
   hospitality idea). The hospitality and experiences products depend entirely on explicit
   guest consent and authorised capture — a different consent model from a parent's own
   album, and one that must be designed before any code.
8. **Rights handling.** Access, erasure and portability exist as owner-only tools. A
   service needs them per data subject, with identity verification and deadlines.
9. **Security.** Breach notification procedure, encryption at rest, access logging,
   penetration testing, sub-processor register.
10. **Local rules.** Portugal's Law 58/2019 sets the age of digital consent at 13; other
    member states differ. Marketing use of any image needs separate consent.

Nothing here is legal advice.
