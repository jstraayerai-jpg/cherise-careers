# Idea Forge

This repository is the owner's inbox and workshop for new product ideas. Ideas arrive at any moment, usually from a phone, and each one should get the best stack available for it, wherever the session happens to be running.

## Why this repo exists

Sessions run in two places that are not equal:

- **Cloud** (started from the phone or claude.ai/code): a fresh Linux container with this repo cloned. Node and npm work. There is no Blender, no real GPU, and none of the files, asset libraries or tools on the owner's desktop.
- **Desk** (Claude Code in VS Code on the owner's desktop): the full stack described in `STACK.md`.

`echo $CLAUDE_CODE_REMOTE` prints `true` in a cloud session and nothing at the desk.

A cloud session left to itself designs around what it has, and the owner never finds out that the idea would have been better with a modelled asset, a baked animation, or anything else that lives on the desk. Everything below exists to stop that. The stack is chosen for the idea first. Where each piece of work happens is decided second.

## Starting a new idea

1. Read `STACK.md`.
2. Copy `ideas/_template/` to `ideas/<slug>/` (short kebab-case slug).
3. Write `IDEA.md` from what the owner said, in their words where possible. Record your assumptions there instead of asking about them. Ask a question only when two readings of the idea would lead to different products, and then ask one.
4. Choose the stack as if you were at the desk with everything in `STACK.md` available. Consider what the owner did not mention: would 3D, custom modelled assets, motion, sound, or anything else on the desk make this product materially better? If so, plan for it. If the plain version is the better product, choose that; 3D that adds load time without adding meaning makes a product worse.
5. Write the decision into `HANDOFF.md`, then tell the owner in a few lines: what it will be built with, anything you added that they did not ask for and why, and what will wait for the desk.
6. Build.

The owner wants momentum. A first pass they can open and react to within one session is worth more than a complete plan.

## Never design down to the container

When part of the chosen stack is not available where you are:

- Build everything else at full quality now.
- Put a stand-in where the missing piece goes, and make the stand-in honest about the real thing: same file path the final asset will have, same scale, pivot and naming, so that replacing it later is a file swap and not a rewrite. A grey box loaded from `public/models/board.glb` is a good stand-in. A CSS gradient where a 3D scene was planned is designing down.
- Add the missing piece to "Needs the desk" in `HANDOFF.md` with enough detail that a desk session can make it without asking: dimensions, poly budget, materials, animation names, export format, target path.

Do not quietly swap the plan for something the container can do. If you think the plan should change, say so and let the owner decide.

## What a cloud session can and cannot check

It can install, build, run tests, start the dev server and load the page in headless Chromium. For 3D that proves the scene loads and does not crash. It cannot judge how the scene looks or how it performs, because rendering there is software-only. List anything that needs eyes or a real GPU under "Needs the desk".

## Handoff

`ideas/<slug>/HANDOFF.md` is how one session passes work to the next. Before a session ends, bring it up to date, commit, and push. A session that picks an idea up starts by reading `IDEA.md` and `HANDOFF.md` and trusts the code over the notes where they disagree.

## Branches

Cloud sessions work on their own `claude/...` branch, so a new idea lives on a branch until it is landed.

- To continue an idea that is not on your branch, find its branch with `git ls-remote --heads origin`, fetch it, and merge it into the branch you are on.
- Landing on `main` happens through a pull request, and only when the owner asks for it (`/land`). At the end of a session it is fine to remind them that `/land` exists.
- `STACK.md` and this file should only change on `main` through a landed pull request, so every session sees the same rules.

## Layout

```
STACK.md                  what the desk has
ideas/<slug>/IDEA.md      what the idea is
ideas/<slug>/HANDOFF.md   stack decision, state of the build, what is next
ideas/<slug>/...          the project itself, self-contained (own package.json)
```

Each idea is self-contained so that it can leave. When one outgrows this repo, `git subtree split --prefix=ideas/<slug>` turns its folder into the history of a repository of its own.

Assets: commit exported runtime assets (`.glb`, textures, audio) inside the idea's folder, because once they are committed cloud sessions can build with the real thing. Commit Blender source files under `ideas/<slug>/assets/source/` when they are under about 50 MB; otherwise leave them on the desk and record their path in `HANDOFF.md`.

## Commands

- `/capture <idea>` start a new idea and build a first pass
- `/pickup <idea>` continue an existing idea
- `/handoff` bring HANDOFF.md up to date, push, and summarise
- `/land` open a pull request to `main` for the current branch
- `/inventory` (desk only) rewrite `STACK.md` from what is installed
