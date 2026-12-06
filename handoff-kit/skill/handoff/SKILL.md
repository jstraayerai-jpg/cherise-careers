---
name: handoff
description: Builds a strategic handoff package (HANDOFF.md, real screenshots, a labelled contact sheet and a ready-to-paste message) so ChatGPT, the user's strategist and independent evaluator, can review Claude Code's work without the conversation. Use when the user types /handoff, says "handoff", "hand this to ChatGPT", "brief my strategist", "prepare a review package", or asks for a quick, standard, deep or visual handoff. Also use it unprompted at the end of a turn that finished meaningful implementation, a creative iteration, an architectural change or a significant discovery, and when a Stop-hook message tagged [handoff] asks for one. Do not use it after routine questions, trivial edits or mid-task.
---

# Strategic handoff

ChatGPT is the user's strategist, creative advisor and independent evaluator; you are the builder.
A handoff gives ChatGPT enough context to evaluate your work **independently**: what was
intended, what exists, what you decided and why, what was proven and what was not. Write it
for a smart reader who has seen none of this conversation and should not have to trust you.

Script: `node <this skill's base directory>/scripts/handoff.mjs <command>`. Below, `H` means
that command. It does the mechanical work (git evidence, screenshots, contact sheet,
redaction, packaging) without model calls. Your job is judgement and writing.

## Arguments

`/handoff [quick|standard|deep|visual] [--full] [--no-shots] [--no-icloud] [focus text]`
- A level overrides the automatic choice. `--full` ignores the previous handoff and writes a
  comprehensive standalone review. `--no-shots` skips capture. Focus text says what ChatGPT
  should concentrate on.

## Procedure

1. **Collect.** Run `H collect` from the project folder. In a repository with several
   projects, pass `--project <folder>`. Add `--verify` only if you have not already run the
   project's tests and build since your last change; otherwise report the results you have.
   It prints the package folder and writes `_evidence/evidence.md`.
   If it says it initialized `.handoff/`, fill in `name`, `purpose`, `audience`, `previewUrl`
   and `capture.states` in `.handoff/config.json` from what you already know (see
   `reference/config.md`). This is a one-time cost per project.

2. **Choose the level.** User's explicit level > hook suggestion > your judgement, informed
   by the recommendation in evidence.md. Rubric in `reference/levels.md`. If the recommended
   level is `none` and nothing meaningful happened, say so in one line and stop.

3. **Read only what you need:** `_evidence/evidence.md` and `.handoff/CONTEXT.md`. Use the
   conversation for everything else. Do not re-explore the codebase to rediscover what you
   already know. Open a source file only to settle a specific claim you are unsure of.

4. **Visual evidence** (standard, deep, visual; quick only when the UI changed):
   - Make sure `capture.states` covers what changed. Add or adjust states for new features
     (incremental edits, not a rewrite). For 3D, canvas or map views use
     `"wait": {"canvasStable": true}` and fixed camera states; for animations, a `storyboard`.
   - Screenshots you already took this session: pass them in with
     `H capture --add "<file>::<Title> — <caption>"`. Test-run screenshots listed in evidence.md:
     `--reuse`. Don't capture a state twice.
   - `H capture` (the project server starts automatically if configured), then `H sheet`.
   - Look at `VISUAL-OVERVIEW.jpg` once (one image read). Check for blank, broken or wrong
     states and warnings ("possibly blank", "frames identical", "console errors",
     "capture failed"). Fix the config and re-run only the affected states with
     `--states <id>`. Read individual screenshots only when the sheet is too small to judge.
   - Never present a mockup or concept as implementation. If you include one, label it
     **[MOCKUP — not implemented]** in the caption.

5. **Write `HANDOFF.md` in the package folder** using `reference/template.md`. Rules:
   - Self-contained: it must make sense without previous handoffs. For incremental
     handoffs, keep the carried-forward sections short (from CONTEXT.md) and put the depth
     into "Changes", "Decisions" and "Verification".
   - Tag claims whose status is not obvious: **[Observed]** (you saw it: test output,
     screenshot, command), **[User-approved]**, **[Recommendation]**, **[Assumption]**,
     **[Unverified]**. Quote the user's own words for requirements and constraints that matter.
   - Include failed experiments, reverted approaches and disagreements with the user
     when they could affect the next strategic decision.
   - Embed screenshots with relative links (`![caption](screenshots/04-shopping-mobile.png)`)
     and refer to them by number.
   - Word targets are guides, not limits. Never drop strategically important information to
     hit a count, and never pad.

6. **Deep only:** `TECHNICAL-APPENDIX.md` is generated from evidence at finalize if you don't
   write one. For a very large diff you may delegate a mechanical summary of
   `_evidence/evidence.json` to a cheaper subagent (model: haiku) and paste its output into
   the appendix. Keep the judgement sections (intent, decisions, strategic review) yourself:
   only you have the conversation.

7. **Update `.handoff/CONTEXT.md`** (under ~500 words). Reconcile it with what you observed:
   correct anything the evidence contradicts (evidence.md lists stale file references), add
   new decisions with their status, and update current state and open questions. It is the
   project's memory for the next handoff. No secrets or personal data. If the repository is
   public, nothing private.

8. **Finalize:** if this work is being committed, commit it first, so the handoff records
   the commit that contains it. Then
   `H finalize --level <level> --summary "<one line>" --milestone "<2–6 words naming it>"`.
   It redacts secrets (pattern scan and `.env` values), checks sections, links and word
   count, writes `CHATGPT-MESSAGE.md` if you have not written a tailored one, updates
   `.handoff/state.json`, writes `LATEST.md`, and on a Mac copies the message plus
   HANDOFF.md to the clipboard. Address every WARNING it prints: fix and re-run finalize.

   **iCloud copy (Mac, automatic).** The package stays where it is, with the project. After
   the redaction, finalize zips its shareable part (documents and screenshots, never
   `_evidence/`) into `iCloud Drive/AI Handoffs/<Project>/<Project>_<Milestone>_<date>.zip`
   for the user's iPhone, checks the copy (size and SHA-256) and asks macOS whether it has
   uploaded. The milestone is the name the user would recognise ("Step 3 Spatial
   Reconciliation"), not a sentence.
   - `iCloud copy: HELD` means emails or phone numbers are in HANDOFF.md. Remove what does
     not belong and re-run finalize. Pass `--privacy-reviewed` only after you have read each
     one and it belongs there (a public contact address, a version number mistaken for a phone).
   - `iCloud copy: NOT made` lists what failed the check (secret files, repository folders,
     raw media, oversized files). Take those out of the package; never work around the check.
   - Repeat the `iCloud sync:` line as printed. "NOT confirmed" means the file is in the
     folder on the Mac and the upload is unproven: say exactly that, never "synced" or "on
     your phone". `H icloud --check` asks again later.

9. **Deliver.** Reply in at most 8 lines: the level and why; the package path; the
   ready-to-paste message in a code block; how to send it:
   - Mac: "Copied to your clipboard; images are in the folder (`handoff copy --image` puts
     the contact sheet on the clipboard)." Add one line with the iCloud ZIP's location
     (Files → iCloud Drive → AI Handoffs → <Project>, and its file name) and the sync status
     as finalize printed it.
   - Cloud session: call SendUserFile with HANDOFF.md, VISUAL-OVERVIEW.jpg and
     CHATGPT-MESSAGE.md (add up to 4 key screenshots for visual handoffs). Nothing is
     uploaded anywhere else.
   Then commit `.handoff/config.json`, `CONTEXT.md` and `state.json` (a small follow-up
   commit), if the project's work is being committed. Never commit `.handoff/out/`.

## An existing handoff ZIP ("put the X handoff on my phone")

`H icloud "<file.zip>" --project "<Project>" --milestone "<Milestone>"` copies a ZIP that
already exists (anywhere, including an external drive) into the same iCloud folder under the
same naming, after the same checks; the original is only read. `--find "<words in its folder or
file name>"` locates it with Spotlight when you do not have the path; `--date YYYY-MM-DD` if the
file's own date is wrong. `H icloud` with no file re-sends this project's latest handoff.
If the check refuses a ZIP, report what it found; do not repack it to get it through
unless the user asks for a cleaned copy.

## When a Stop hook asks ([handoff] message)

The hook only measures change size. You decide whether the work is meaningful and finished.
If it is, run this procedure. If the work is mid-flight, trivial, or you are waiting for the
user, reply with exactly one line, `Handoff deferred: <reason>`, and stop.

## Never

- Include credentials, tokens, `.env` values, customer data or unrelated personal data.
- Upload, publish or share a package anywhere without the user's explicit approval. The one
  standing approval is the ZIP in the user's own iCloud Drive `AI Handoffs` folder.
- Put raw private media, large source assets, repositories or anything the check refused
  into iCloud Drive, by hand or by loosening the limits.
- Say an iCloud copy has synced unless finalize or `icloud --check` printed "confirmed".
- Run a deep audit for a trivial change, or produce a handoff after routine questions.
- Claim something works that you did not observe; mark it [Unverified] instead.
