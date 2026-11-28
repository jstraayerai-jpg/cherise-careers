---
description: Continue an existing idea in this repo, on the phone or at the desk. Use when the owner asks to continue, resume, pick up, or keep going on an idea that already exists.
argument-hint: <idea name or slug>
---

Continue this idea: $ARGUMENTS

1. Find it. Look in `ideas/` on the current branch. If it is not there, run `git ls-remote --heads origin`, fetch the branch that holds it, and merge that branch into the one you are on. If several ideas could match, list them and ask which.
2. Read its `IDEA.md` and `HANDOFF.md`, then look at the code. Where the notes and the code disagree, trust the code and correct the notes.
3. Check where you are with `echo $CLAUDE_CODE_REMOTE` (`true` means cloud).
   - At the desk: start with the "Needs the desk" list. Make the real assets, replace the stand-ins, and look at anything marked as not checked.
   - In the cloud: take the next steps that do not need the desk.
4. Tell the owner in two or three lines what you are about to do, then do it.
5. Before finishing, bring `HANDOFF.md` up to date, commit, and push.
