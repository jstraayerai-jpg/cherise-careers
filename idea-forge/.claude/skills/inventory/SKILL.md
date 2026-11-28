---
description: Desk only. Rewrite STACK.md from what is actually installed on this machine, so cloud sessions know what the desk can do.
disable-model-invocation: true
---

Rewrite `STACK.md` so that a cloud session, which cannot see this machine, knows exactly what the desk can do.

First run `echo $CLAUDE_CODE_REMOTE`. If it prints `true` you are in a cloud container, not at the desk: stop and tell the owner this command has to be run from Claude Code on their desktop.

Otherwise inspect the machine; do not rely on what the current file says. Find out:

- Operating system, CPU, RAM, GPU
- Blender: version, render engines, enabled add-ons, and whether glTF export works from the command line (`blender --background --version`)
- Where 3D assets, textures, HDRIs, fonts, audio and reference material live on disk, with a rough count of each
- Node version, package managers, globally installed tools, and the frameworks used most across the owner's existing projects (look at recent `package.json` files)
- How Three.js is usually used here: plain, React Three Fiber, drei, post-processing, physics
- Other creative software installed (image, video, audio, design, CAD)
- The tools, MCP servers and command-line programs available to Claude Code in this session
- Anything else on this machine that would change what can be built

Ask the owner one question at the end: is there anything they use that you could not see, such as hardware, subscriptions or services.

Then write `STACK.md` with:

1. A status line: "Verified at the desk on <date>".
2. One section per area. For each item give what it is, its version, and one line on what it makes possible for a product.
3. A section "What this means for ideas": the kinds of work that can only happen at the desk, and the kinds a cloud session can do alone.

Leave out passwords, keys, tokens and personal file contents. Paths to asset folders are fine.

Commit the change and push. `STACK.md` should reach `main`, so if you are not on `main`, tell the owner to run `/land`.
