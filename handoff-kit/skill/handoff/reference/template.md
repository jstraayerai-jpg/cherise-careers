# HANDOFF.md template

Copy the skeleton, delete guidance lines (in _italics_), keep headings so `finalize` can check
structure. Section depth by level:

| Section | Quick | Standard | Deep | Visual |
|---|---|---|---|---|
| 1 Identity | one line | full | full | full |
| 2 Original intent | one line | full | full + constraints | one paragraph |
| 3 Current state | — | full | full | brief |
| 4 Changes | **core** | full | full | brief |
| 5 Decisions | only if any | full | full + alternatives | visual decisions only |
| 6 Visual evidence | if UI changed | 3–6 shots | as needed | **core** |
| 7 Interaction walkthrough | — | key journeys | all journeys | **core** |
| 8 Verification | **core** | full | full + gaps | brief |
| 9 Limitations | only if any | full | full | visual issues |
| 10 Strategic review | 1–3 lines | full | full | full |

For Quick handoffs, merge sections 1, 4, 8 and 10 into four short paragraphs under those
headings.

Status tags (use where the status is not obvious from context):
**[Observed]** seen this session (test output, screenshot, command) · **[User-approved]** ·
**[Recommendation]** Claude's view · **[Assumption]** · **[Unverified]** claimed or expected but not checked.

---

```markdown
# <Project> — <Level> handoff · <YYYY-MM-DD HH:MM TZ>

> <One sentence: what happened since the last handoff and the one thing ChatGPT should weigh in on.>

## 1. Project identity
- **Project:** <name> — <purpose in one line>
- **Audience:** <who it is for>
- **Version / commit:** <version> · `<branch>` @ `<sha>` (<n> uncommitted changes, if any)
- **Preview:** <URL, or "local only: npm run dev">
- **Handoff:** <level>, previous: <id or "first handoff">

## 2. Original intent
_What the user asked for and the outcome we are trying to achieve. Quote the user's own words
for requirements and constraints that matter. Note any explicit exclusions._

## 3. Current state
_What exists and works now, as a user would experience it. Distinguish [Observed] from
[Unverified]. Include where it runs and how to open it._

## 4. Changes since the previous handoff
_What changed and why, grouped by user-visible effect, not by file. Mention commits only
when helpful. Include experiments that failed or were reverted._

## 5. Decisions and rationale
| Decision | Why | Alternatives considered | Status |
|---|---|---|---|
| | | | User-approved / Claude's call / Assumption |

_Add trade-offs and any disagreement with the user that could matter later._

## 6. Visual evidence
![Visual overview](VISUAL-OVERVIEW.jpg)

1. **<state title>** (`screenshots/01-…png`): <what to look at, what is new, what is wrong>.
2. …

_Real screenshots of the running app only. Label anything else [MOCKUP — not implemented]._

## 7. Interaction walkthrough
_The main journeys step by step: what the user does, what happens, notable transitions,
controls, empty and error states. Reference screenshot numbers._

## 8. Verification
| Check | Result | Evidence |
|---|---|---|
| Unit tests | PASS 24/24 | `npm test` |
| Build | PASS | `npm run build` |
| Visual capture | 8 states, 0 console errors | contact sheet |

**Not verified:** _list what was not checked and why (devices, browsers, real data, performance,
accessibility)._

## 9. Limitations and opportunities
_Known problems, technical constraints, unfinished elements, risks, and improvements worth
considering._

## 10. Strategic review
**Open questions for the user / strategist**
1. …

**Decisions needed** (who decides, by when if it matters)
- …

**Claude's recommended next steps** [Recommendation]
1. …
```
