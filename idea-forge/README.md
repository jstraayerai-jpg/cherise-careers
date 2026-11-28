# Idea Forge

A home for ideas the moment they happen. Capture and start building from a phone, finish with the full desktop stack, and lose nothing in between.

## On the phone

Open the Claude app, start a Code session on this repository, and say the idea, or type:

```
/capture a 3D configurator that lets people design their own surfboard
```

Claude picks the best stack for the idea as if it were sitting at the desktop, builds everything it can in the cloud, puts honest stand-ins where desktop-only pieces go, and writes down exactly what the desktop needs to finish.

## At the desk

Open this repository in VS Code, pull, and in Claude Code type:

```
/pickup surfboard-configurator
```

Claude reads the handoff, makes the real assets in Blender, swaps out the stand-ins, and checks the things a cloud session could not see.

To move a whole conversation instead of only the code, the Claude Code panel in VS Code lists cloud sessions in its session history, and `claude --teleport` in a terminal does the same from the command line.

## From the phone, using the desk

When the desktop is on, type `/remote-control` in Claude Code in VS Code. That session then appears in the Code tab of the phone app and runs on the desktop with everything installed there.

## Commands

| Command | What it does |
|---|---|
| `/capture <idea>` | Start a new idea and build a first pass |
| `/pickup <idea>` | Continue an existing idea |
| `/handoff` | Save progress so another session can continue |
| `/land` | Open a pull request so the idea reaches `main` |
| `/inventory` | Desk only: record what the desktop really has in `STACK.md` |

## One-time setup at the desk

Run `/inventory` once from Claude Code in VS Code, then `/land`. Until then `STACK.md` only holds what was said in conversation.

## How it is organised

- `CLAUDE.md` holds the rules every session follows
- `STACK.md` describes what the desktop has
- `ideas/<name>/` holds one idea each, self-contained so it can move to a repository of its own later
