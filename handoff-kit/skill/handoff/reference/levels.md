# Choosing a handoff level

| Level | Words (guide) | Screenshots | Use for |
|---|---|---|---|
| **Quick** | 100–250 | 0–2, only if the UI changed | Small fixes, tweaks, a minor discovery worth recording |
| **Standard** (default) | 400–800 | ~3–6 meaningful states | A completed feature, a creative iteration, a notable bug fix |
| **Deep** | 1,000–2,500+ | as many as the story needs | Major milestones, audits, architectural decisions, first handoff of a large project, complex strategic reviews |
| **Visual** | 150–600 | the core of the package | Design and look-and-feel iterations, where the screenshots are the story |

The collector's recommendation is mechanical: change size, file types, dependency and config
changes, new folders, first handoff. Override it with what you know:

- **Up** a level when a decision has long-term consequences (data model, hosting, a
  dependency, a direction the user must confirm), when you disagree with the user on
  something that matters, or when the work diverged from the original intent.
- **Down** a level when a large diff is mechanical (renames, generated files, data entry).
- **Visual** when most of the value is in how it looks or moves.
- **No handoff** after questions, explorations without a result, trivial edits, or when the
  work is mid-flight. Defer until the piece of work is complete.

Never sacrifice strategically important information to fit the word guide. Never pad to
reach it either.
