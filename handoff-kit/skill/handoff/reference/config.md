# `.handoff/` reference

```
<project>/.handoff/
  config.json        committed — identity, thresholds, capture plan, checks
  CONTEXT.md         committed — the short project memory, reconciled each handoff
  state.json         committed — last handoff (commit, level, summary) + last 20 entries
  .gitignore         ignores out/, current.json, *.local.json
  state.local.json   this machine only — where the last package folder is
  out/               cloud sessions only — packages (never committed)
```

Set `"context": {"commit": false}` to keep CONTEXT.md and state.json out of git (for example
in a public repository holding private work). Continuity then lasts only on that machine.

## config.json

```jsonc
{
  "name": "My App",
  "slug": "my-app",                      // output folder name
  "purpose": "One line",
  "audience": "Who it is for",
  "previewUrl": "https://…",             // shown in the identity section and the contact sheet
  "auto": "auto",                        // Stop hook: auto (ask Claude) | remind (tell the user) | off
  "thresholds": { "files": 4, "lines": 150, "cooldownMin": 45 },
  "ignore": ["src/generated/**"],        // added to the built-in ignore list (lockfiles, dist, …)
  "verify": [ { "name": "unit tests", "command": "npm test --silent", "timeoutSec": 300 } ],
  "clipboard": true,                     // finalize copies to the clipboard on a Mac
  "output": { "dir": null },             // override the output folder
  "capture": {
    "serve": { "command": "npm run dev -- --port 5199 --strictPort --host 127.0.0.1",
               "url": "http://127.0.0.1:5199/", "cwd": ".", "readyTimeoutSec": 90 },
    "baseUrl": "http://127.0.0.1:5199/", // or a deployed preview URL (then no server is started)
    "viewports": {
      "desktop": { "width": 1440, "height": 900 },
      "mobile":  { "device": "iPhone 13", "deviceScaleFactor": 2 }
    },
    "defaults": { "viewports": ["desktop", "mobile"], "waitMs": 400, "reducedMotion": true, "fullPage": false },
    "initScript": "window.__HANDOFF__ = true",  // runs before page scripts (seed data, fix Math.random…)
    "reuse": ["e2e/screenshots/**/*.png"],
    "states": [ /* see below */ ]
  }
}
```

## Capture states

Each state is captured on each of its viewports, in order, in one browser context per
viewport (so storage carries over from state to state, like a real user session).

```jsonc
{
  "id": "checkout",                    // file names: 04-checkout-mobile.png
  "title": "Checkout with two items",
  "caption": "What to look at",
  "path": "#/checkout",                // relative to baseUrl (or "url": absolute)
  "viewports": ["mobile"],             // default: capture.defaults.viewports
  "fresh": false,                      // new page before this state
  "actions": [                         // run in order before the screenshot
    { "click": "text=Add to basket" }, // performed as a tap on touch devices
    { "fill": ["#email", "test@example.com"] },
    { "press": "Enter" },
    { "hover": ".menu" },
    { "scroll": 600 },  { "scrollTo": "#reviews" },
    { "waitFor": ".toast" }, { "waitForFunction": "window.appReady === true" },
    { "eval": "window.scene.setCamera('front')" },
    { "drag": [400, 300, 600, 300] },
    { "wait": 500 }, { "clearStorage": true }
  ],
  "wait": {                            // after actions
    "selector": ".loaded",
    "function": "window.__READY__",
    "networkIdle": true,
    "canvasStable": { "selector": "canvas", "timeoutMs": 20000, "intervalMs": 300, "stableFrames": 2 },
    "ms": 300
  },
  "selector": "#preview",              // screenshot just this element
  "fullPage": true,
  "issue": true,                       // mark as a known problem (red on the contact sheet)
  "storyboard": { "frames": 6, "intervalMs": 250, "between": [ { "press": "ArrowRight" } ] }
}
```

### 3D, WebGL and maps

- Expose a ready flag and camera presets from the app in development, for example
  `window.__READY__ = true` after assets load, and `window.__setCamera(name)`.
- Use `"wait": { "function": "window.__READY__", "canvasStable": true }`. Canvas stability
  compares consecutive screenshots of the canvas until two are identical; with a
  continuously animated scene it times out and the contact sheet marks it "canvas not settled".
- For deterministic frames, pause the render loop or freeze time in `initScript`
  (for example override `performance.now` / `requestAnimationFrame`) when the app allows it.
- Turntables and transitions: `storyboard` with `between` actions (camera steps, key presses).

### Alternative designs and known problems

Capture an alternative as its own state (`"path": "/?variant=b"`, or an `eval` action that
switches theme or layout) and say so in the title, e.g. "Alternative B: compact cards".
Mark a state that shows a known problem with `"issue": true`; it is outlined in red on
the contact sheet.

### Before / after

`sheet` compares each capture with the same state in the previous package on this machine.
Changed states show both images side by side; identical ones are marked "unchanged since
last handoff". Keep state ids stable across handoffs for this to work.
