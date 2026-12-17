---
name: teach-me-this-app
description: Walk the user through doing something themselves in the app on their screen, one step at a time, pointing at exactly where to click. Use when they ask "how do I…", "show me how", "teach me", or "walk me through" for a task in an app.
---

# Teach me this app

The user wants to *learn* — they do the clicking, you guide. Never click or type for them in this skill.

## Steps

1. Call `look` to see the app and its UI elements.
2. Work out the shortest path to what they asked. If you're unsure where something lives in this app, use
   `web_search` for the app's official docs ("<app name> how to <task>").
3. For each step:
   - `point` at the exact control with a numbered `badge` mark, plus a `circle` or `box` around the control.
   - Say what to do in one short sentence in the `wait_for_user` message, e.g.
     "Step 2 — click **Export** (circled), then pick PNG."
   - After they click Next, `look` again to confirm the step worked before moving on. If the screen didn't change
     the way you expected, adjust and re-point instead of continuing blindly.
4. Keep it to the fewest steps possible (usually 2-6). If a step needs typing, tell them what to type.
5. Finish with a one-line recap and, if useful, a tip for doing it faster next time (a keyboard shortcut).

## Tips

- Prefer coordinates from the UI element list (`e12 Button "Save" x y w h`) over guessing from the screenshot.
- If a menu must be opened first, make that its own step.
- If the app is in a different language, use the labels exactly as they appear on screen.
