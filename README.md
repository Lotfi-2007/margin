<div align="center">

<img src="resources/icon.png" alt="Margin's icon" width="96">

# Margin

**An AI assistant that lives at the top of your Windows screen.**<br>
It sees what you're working on, sketches the answer, points at what to click, or does it for you.

[![Download for Windows](https://img.shields.io/badge/Download_for_Windows-b4502f?style=for-the-badge&logoColor=white)](https://github.com/Lotfi-2007/margin/releases/latest)
[![Support on Ko-fi](https://img.shields.io/badge/Support_on_Ko--fi-ff5e5b?style=for-the-badge&logo=kofi&logoColor=white)](https://ko-fi.com/lotfi_)

![Windows 10 and 11](https://img.shields.io/badge/Windows-10_%7C_11-23262b?style=flat-square)
![Electron](https://img.shields.io/badge/Electron-45-23262b?style=flat-square&logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-23262b?style=flat-square&logo=typescript&logoColor=white)
![Your own API keys](https://img.shields.io/badge/API_keys-your_own-23262b?style=flat-square)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-23262b?style=flat-square)](LICENSE)

[Features](#features) · [Get started](#get-started) · [Shortcuts](#shortcuts) · [Privacy](#privacy-and-safety) · [Development](#development) · [Changelog](CHANGELOG.md)

</div>

![Margin answering a question: the notch at the top of the screen, the answer on the left and a hand-drawn diagram of a bike drivetrain on the right](docs/screenshots/hero.png)

Margin runs on **your own API keys**: DeepSeek for the AI and, if you want to talk to it, Deepgram for speech. There is no account and no subscription, and you pay the providers directly for what you use.

## Features

### Live mode

Press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>L</kbd> and talk. Margin answers while you work, points at things on your screen, and uses your PC for you: clicks, tabs, windows, apps and longer tasks. Interrupt it, correct it, or stop it just by speaking.

![Live mode: the user asks about a part of a cell diagram. Margin circles the mitochondrion, explains it in a bubble under the notch, and writes a PDF summary in the background](docs/screenshots/live-mode.png)

### Answers you can see

Diagrams are drawn by hand, line by line, as the answer streams in. Ten layouts and a library of hand-drawn icons keep them clear. Margin draws only when a picture helps; simple questions get a simple answer.

![Four of the ten layouts: a list, numbered steps, a comparison, and pros and cons](docs/screenshots/explainers.png)

### 3D figures you can take apart

Ask how a machine works and get a labeled figure of it. Turn it, move its parts with a slider, or open it up.

| Assembled | Taken apart |
|:---:|:---:|
| ![An isometric figure of a dial indicator with labeled parts and a slider](docs/screenshots/figure-3d.png) | ![The same figure taken apart, with every part floating in place](docs/screenshots/figure-3d-apart.png) |

### It shows you where

Circles, arrows, numbered steps and notes are drawn on top of your real apps, right on the button you're looking for.

![Margin's marks over a settings window: a loop around Save, a box around a setting, an arrow, two numbered steps and a note](docs/screenshots/screen-marks.png)

### It does the work

Agents run in the background with your files, apps, browser and the web. They can tidy folders, research a topic, fill in forms, write designed PDFs and keep your calendar. Anything sensitive waits for your approval.

### A notch that stays out of the way

It shows what Margin is doing, what music is playing and your next event, then shrinks to a thin handle over your apps.

![The notch in eight states: resting, listening, thinking, drawing, working, asking for approval, done, and after an answer](docs/screenshots/notch-states.png)

### And also

- **Read aloud** with voices that run on your PC, ten built in plus your own.
- **Skills:** add your own instructions as a folder or a zip with a `SKILL.md`.
- **Usage:** see what Margin costs you by day, month, provider and task.
- **Light and dark themes,** three accent colors and three drawing styles.

<details>
<summary><b>More screenshots</b></summary>
<br>

| | |
|:---:|:---:|
| ![The notch menu with the ask field, a running agent and recent questions](docs/screenshots/notch-menu.png)<br>The notch menu | ![Settings open inside the notch](docs/screenshots/settings-in-notch.png)<br>Settings inside the notch |
| ![The Appearance page](docs/screenshots/appearance.png)<br>Appearance | ![The Usage page with a 30-day chart](docs/screenshots/usage.png)<br>Usage |
| ![The Skills page](docs/screenshots/skills.png)<br>Skills | ![The first-run welcome page](docs/screenshots/onboarding.png)<br>First run |

![Settings in the dark theme and in the light theme, side by side](docs/screenshots/light-dark.png)

</details>

## Get started

1. **Download** Margin from the [latest release](https://github.com/Lotfi-2007/margin/releases/latest). The **Setup** file installs it with the voices included. The **Portable** file runs without installing and keeps its data in a folder next to it.
2. **Open it.** The files aren't code-signed, so Windows SmartScreen may warn you: choose **More info**, then **Run anyway**.
3. **Add your keys.** The first run asks for a [DeepSeek key](https://platform.deepseek.com) (required) and a [Deepgram key](https://console.deepgram.com) (optional, for talking to Margin).

Margin needs Windows 10 or 11, and tells you when a new version is out.

## Shortcuts

| Keys | What they do |
|---|---|
| Hold left <kbd>Ctrl</kbd> + left <kbd>Alt</kbd> | Talk, and let go to send. Draw on the screen while you speak to show what you mean. |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>L</kbd> | Start or end live mode. |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>X</kbd> | Type a question. |
| <kbd>Esc</kbd> <kbd>Esc</kbd> | Stop Margin and take back the mouse and keyboard. |

Click the notch for the menu, or the tray icon for everything else.

> [!NOTE]
> Live mode works in English, French, Spanish, German, Italian, Portuguese, Dutch, Russian, Hindi and Japanese. Arabic isn't supported in live mode yet.

## Privacy and safety

| What | Where it goes |
|---|---|
| **Your screen** | Captured only when you ask something, or when a task you started needs a fresh look. The picture, the window's name and its buttons go to DeepSeek with your question. Screenshots are never saved. |
| **Your voice** | Sent to Deepgram only while you hold the talk keys or while live mode is on. Live mode also sends the names it finds on your screen, so it hears them right. |
| **Your keys** | Encrypted by Windows and stored on your PC. They are never shown again. |
| **Your history** | Stays on your PC. Clear it any time in Settings. |
| **Read aloud** | Made on your PC. |

**Margin always asks first** before it deletes or moves files, installs software, changes system settings, sends messages, buys anything, or types into a password field. You see exactly what will happen, and allow or deny it.

## Development

Margin is built with Electron, React and TypeScript. You need Windows 10 or 11 and Node.js 20 or newer.

```bash
git clone https://github.com/Lotfi-2007/margin.git
cd margin
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app with hot reload |
| `npm test` | Runs the unit tests |
| `npm run typecheck` | Checks the types |
| `npm run dist` | Builds the setup and portable files into `release/` |

If npm skipped Electron's download, run `node node_modules/electron/install.js` once.

Want to change something? Read the [contributing guide](CONTRIBUTING.md) first.

<details>
<summary><b>How the code is organized</b></summary>
<br>

| Folder | What's inside |
|---|---|
| `src/main` | The app itself: windows, settings, the AI clients, answers (`ask/`), agents (`agent/`), live mode (`livemode/`), voice, skills and the tray |
| `src/renderer` | The interface, in React: the notch, answer windows, the screen overlay, Settings and the first run |
| `src/shared` | What both sides use, including the scene language that the AI writes and Margin draws (`scene/`) |
| `resources` | The Windows helpers (PowerShell and C#) for the mouse, keyboard, windows, text recognition and media |

Preview pages with sample data run in any browser while developing: `#/dev-notch`, `#/dev-bubble`, `#/dev-panel`, `#/dev-sketch`, `#/dev-explainers`, `#/dev-overlay` and `#/dev-ui`.

</details>

<details>
<summary><b>Writing a skill</b></summary>
<br>

A skill is a folder with a `SKILL.md`:

```markdown
---
name: weekly-report
description: Format my weekly report the way my team likes. Use when I ask for a weekly report.
---

# Weekly report
1. …
```

It can also include `scripts/`, `references/` and `assets/`. Margin reads the name and description first, and loads the rest only when a task needs it. Import a skill as a zip from Settings; Margin checks every file before writing anything, and never runs a script while importing.

</details>

## Support the project

Margin is made by one person. If it saves you time, you can support its development on Ko-fi. Thank you!

<a href="https://ko-fi.com/lotfi_"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support me on Ko-fi"></a>

Found a bug or have an idea? [Open an issue](https://github.com/Lotfi-2007/margin/issues/new/choose). Found a security problem? Please [report it privately](SECURITY.md).

## Credits

- The style of the 3D figures follows [Anatomy](https://github.com/wheresryan22/anatomy) (MIT).
- The voices are made with [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) by Supertone (OpenRAIL-M license).

## License

Copyright © 2026 Lotfi. Margin is free software under the [GNU General Public License v3.0](LICENSE): you can use, study, change and share it. If you share a changed version, you must share its source code under the same license. It comes with no warranty.

The voice model and the other parts made by other people keep [their own licenses](THIRD-PARTY-NOTICES.md).

---

<div align="center">
<sub>Made by <a href="https://github.com/Lotfi-2007">Lotfi</a></sub>
</div>
