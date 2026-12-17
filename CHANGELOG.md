# Changelog

## 1.1.0

### Live mode: just talk

- Press Ctrl+Alt+L (or Go live in the notch menu) and talk, with no key to hold. Margin answers as you finish speaking, marks things on your screen, opens apps, and does tasks on your PC while you keep talking.
- With read aloud off, replies are written live in a bubble under the notch, with your words above them. With it on, Margin speaks.
- Talk over it to interrupt. Coughs, typing, music, "mm-hm" and Margin's own voice don't interrupt it. Someone else speaking clearly nearby still can: use Mute.
- Change a task while it runs: "and email it to Sara", "no, the other one", "wait", "go on", "stop".
- Your hands come first: use the mouse or keyboard and a live task waits until you have been still for 2 seconds. Esc twice stops everything.
- A spoken "yes" allows ordinary actions. Deleting, sending, paying, installing and passwords always need a click.
- The microphone is open only while live mode is on, and the notch shows it the whole time. It closes when you mute, lock the PC or put it to sleep, and after 10 quiet minutes.
- Works in English, French, Spanish, German, Italian, Portuguese, Dutch, Russian, Hindi and Japanese. Not in Arabic yet.

### Faster on the screen

- Screenshots are sent as WebP: about 66% smaller, and small text reads just as well.
- Reading the text on your screen takes about 0.2 s instead of 0.9 s.
- Names are heard right: live mode tells the speech recognition which names are on your screen. In tests with four voices, names recognized went from 20 to 40 of 44, and word errors from 18.5% to 6.8%. The microphone sound is also cleaner, for push-to-talk too.
- Requests with several parts are finished: "close this page and go to YouTube" happens in that order, and when the first steps were only part of it, Margin looks again and does the rest by itself.
- Tabs are closed and shown by name, wherever the browser keeps them.
- Something that takes a menu (reacting to a message) is carried through to the end.
- A page that is still loading is left alone instead of being opened again, and live tasks no longer reach for command lines to control apps.
- A name that was misheard goes to the one on your screen that sounds like it.
- A message waiting for Allow is dropped when you move on, and is never sent if another chat is in front by then.
- What you tell Margin to click, it clicks, without asking "Can I go on?". Sending, buying, deleting and passwords still always ask.
- Small things are done on the spot: "drop a like", "mute it", "click the first video" are one AI call, with no second AI to look and think again. Maximize, minimize, scroll, pause, "go back", "close this tab", "open Brave" and "go to YouTube" need no AI at all.
- Opening an app that is already open brings it to the front instead of starting another.
- A position guessed from the picture is never clicked: it has to match a button of that name, or be found up close first.
- Questions ("what happens if I click this") never click anything.
- Live tasks need one AI call per step instead of two, do several sure actions at once, and wait only until the screen settles.
- Agents can click by element or by the words on a button, and switch to a window that is already open.

### It decides before it draws

- Margin first decides whether a request needs a task, words, or words and a sketch. The notch no longer says it is drawing for questions that need no drawing.
- The drawing and the written answer close separately. Closing one leaves the other open.

### The notch no longer gets stuck when you click it

- With another app in front, Windows refused to give the opened menu the keyboard: the menu looked open, but typing and Esc went to the app behind it, so the notch seemed broken. Margin now brings the menu to the front for real, and gives the keyboard back to the app you were in when it closes.
- Clicking the notch while an answer was being drawn wiped its marks off the screen. The marks now stay until you ask something new.
- Stopping a spoken answer, or an empty dictation, made the notch say it was idle while the drawing was still coming. It now shows the work until the answer is done.
- Each click on the notch slightly resized its window on scaled displays (Windows rounds 860 px to 861 or 865), which made it flash. It now only moves when the screen changes.
- A quick second click no longer reopens the menu you just closed.
- After sleep, unlock or a screen change, the notch is put back on top and in place, and can't be left as an invisible window that eats clicks.
- If the notch's page ever fails, it restarts on its own instead of disappearing until Margin is restarted, and the error is written to margin.log (page errors never reached the log before).

### Live in the notch: now playing and a calendar

- Now playing: the notch shows what is playing on your PC (any app that shows up in the Windows volume flyout: Spotify, YouTube in the browser, Telegram, VLC...). At rest it shows the cover as a small turning record with the title; rest the mouse on it for play, pause, skip and a hand-drawn progress line you can click to jump. The thin handle doubles as the track's progress.
- Calendar: today's date sits in the notch, and an event coming up within the hour shows its name and "in 12 min". The menu has a tear-off page for today with your events; click it for the month, to see other days and add events. Margin reminds you before an event, with a Windows notification and in the notch.
- All of it is adjustable in Settings, Notch, "Live in the notch": now playing and the calendar on or off, what the resting notch shows (auto, music, date, just Margin), opening on hover, when to remind you, and the first day of the week.

### Agents can make PDFs, keep your calendar and control music

- "Make me a PDF of...": agents write the document in Markdown and Margin lays it out as a designed PDF (title block, headings in your accent color, tables, lists, quotes, code, pictures, page numbers). Same approval rules as writing a file.
- "Remind me about the dentist on Friday at 3", "what do I have this week": agents add, list and remove calendar events (removing one asks first).
- "Skip this song", "what's playing?": agents read and control what is playing.

### A new 3D engine: figures

- 3D answers are now isometric technical drawings instead of glossy models: flat four-tone parts with thin ink outlines on the paper, inside a card with the figure number, title, a hint and a live readout. The look follows the [Anatomy](https://github.com/wheresryan22/anatomy) skill's figures (MIT); the engine and the scene language are Margin's own.
- Figures ink themselves in live: each part's lines are drawn stroke by stroke as the answer streams, then its faces fade in.
- Figures follow your theme and accent: tones come from the theme's paper and ink (Sketchbook, Blueprint, Glass), and the accent you pick in Settings colors the needle, the highlighted parts, the callout dots and the controls.
- Take apart: every figure has a Take apart button that opens it into an exploded view, part by part; figures of machines also open under the pointer.
- Live controls: a figure can carry a slider, a button, a hover action or a calm loop that slides, turns and lights its parts, with a readout that follows ("reads 5.7 mm").
- Better results from small models (DeepSeek Flash): parts are attached to each other (`on=base at=top`) and Margin computes the exact position, so nothing floats; and there are ready-made detailed parts (plate, dial, knob, screw, gear, spring, ruler, grille, button, screen, handle, fan, pipe) that carry their own small features.
- Drawings made with earlier versions still open.

### Figures you can play with

- Tweaks: every figure has a Tweaks panel (button or T) with the controls the AI gave that figure (a second thing that moves, a setting to compare, a cover to lift) and the view's own: Iso, Front, Side or Top, how far it is taken apart, motion speed, line weight, labels and a turntable.
- Hover a part to see its name; drag a part that moves to run it (a block on a carriage drags the carriage), and the slider, needles and readout follow.
- Click a part to see it on its own while the rest fades to a line drawing; click it again (or Esc) to bring everything back.
- Keys once the figure is clicked: arrows drive it, E takes it apart, L hides labels, T opens Tweaks, R resets the view.

### Fixes

- Letting go of the talk keys very quickly could leave the microphone open.
- Buttons named Send, Pay or Delete always ask first, whatever the AI says the click is for. Harmless commands such as Format-Table are no longer called disk formatting.
- The notch offers Clear marks as soon as marks are on screen, even while the sketch is still being drawn or checked (Close answer still waits until the answer is complete).
- A missed release of the talk keys, or pausing Margin while holding them, no longer leaves a screen catching every click (the notch's included).

## 1.0.0

Margin's first major release. Every part of the app was redesigned, from the notch to the drawings, so it looks and feels like a finished product instead of a prototype.

### A new look

- One design system across the app: Inter for the interface, the Caveat hand for drawings, and a warm paper palette with Terracotta as the default accent (Pencil Ochre and Fountain-pen Blue are in Settings).
- Light, dark or system theme.
- Motion everywhere: panels grow out of the notch, pages slide, lists rise in, sketches draw themselves.

### The notch

- Attached to the top edge (default) or floating just below it.
- Shrinks to a thin handle over the desktop and apps, and stays full size in your browser.
- Five interactive idle animations (Watch, Peek, Doze, Welcome back, Celebrate), each one switchable, with previews.
- A new menu inside the notch: ask field with attachments, running agents, recent questions, parked windows.
- Settings can open inside the notch or as its own window.
- Approvals show the risk first, one at a time.

### Answer windows

- New window frame with minimize, maximize and restore, pin, read aloud and 2D/3D switch.
- Conversations keep every turn, with a loading skeleton and clear error cards with Try again.
- Minimize pulls a window into the notch like a black hole; parked windows wait in the menu, with their names, and come back where they were.
- Attach files and images to a question (images go to models that can see).

### Drawings

- A library of 107 hand-drawn icons and ten ready-made explainer layouts: list, steps, compare, pros and cons, timeline, cycle, hub, funnel, 2×2 and key numbers.
- Cleaner 2D strokes, crisper arrowheads, labels that never sit on a line.
- 3D models with studio lighting, a ground shadow, ink outlines, material presets (metal, glass, rubber), callout labels, a camera intro and Reset view.

### On your screen

- Marks with a white halo and shadow that read on any app; labels, numbered badges and sticky notes on paper.
- Marks draw in at their own pace; the buddy cursor turns into a pen and traces them.
- Draw while talking now shows a frame and a hint, in its own color.

### Settings

- Rebuilt and searchable, with every page on the new components.
- New Skills page with search, an install preview and inline delete.
- New History with search and day groups.
- New Usage page: filter by today, yesterday, 7 days, 30 days or year; see costs by provider (DeepSeek, Deepgram voice minutes) or by task, plus tokens and cache savings.
- App icon picker: Margin line (default), Notch or Squiggle.

### First run

- A five-step setup: welcome, DeepSeek key, voice (optional), look, and a first question with a live sketch.

### Windows

- New app icon, and a tray icon that matches a light or dark taskbar.
- Right-click tray menu with status, Clear marks, Bring back windows, Usage, Check for updates and Pause Margin for 1 hour.
- Notifications come from Margin with its icon; update notices have Download and Later; long agent tasks tell you when they finish.
- Branded installer with a Margin sidebar and Run Margin at the end. The installer is now `Margin-Setup-<version>.exe`.

### Fixes

- A saved API key no longer shows an open edit field when Settings opens.
- Minimizing one answer window no longer minimizes its partner.
- Plenty of small layout fixes found along the way.
