---
description: Start a new product idea in this repo and build a first pass. Use when the owner describes a new idea, says "I have an idea", or asks to capture or start something new.
argument-hint: <the idea, in your own words>
---

The owner has a new idea:

$ARGUMENTS

Follow "Starting a new idea" in `CLAUDE.md` from step 1. In short:

1. Read `STACK.md`.
2. Check `ideas/` and `git ls-remote --heads origin` for an existing idea this might be a continuation of. If one clearly matches, say so and continue it instead of starting a duplicate.
3. Copy `ideas/_template/` to `ideas/<slug>/` and write `IDEA.md`.
4. Choose the stack as if at the desk, write the decision into `HANDOFF.md`, and tell the owner the decision in a few lines before building.
5. Build a first pass the owner can open. Where a piece needs the desk, follow "Never design down to the container".
6. Run what can be run here and record what was and was not checked.
7. Bring `HANDOFF.md` up to date, commit, and push.

Finish with a short report: what exists now and how to open it, what is a stand-in, and what is waiting for the desk.
