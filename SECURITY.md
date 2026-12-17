# Security policy

Margin can see your screen, hear your microphone and control your PC when you ask it to, so security reports are taken seriously. Thank you for helping.

## Supported versions

Only the [latest release](https://github.com/Lotfi-2007/margin/releases/latest) gets security fixes. Please check that the problem is still there before you report it.

## Report a vulnerability

**Please don't open a public issue for a security problem.**

Report it privately: open the [Security tab](https://github.com/Lotfi-2007/margin/security) and choose **Report a vulnerability**. Only you and the maintainer can see the report.

Please include:

- what an attacker could do, and what they need for it
- the steps to reproduce it, with a small example if you can
- your Margin version (Settings > About) and Windows version

Remove API keys, private messages and other personal details from screenshots and logs first.

## What happens next

Margin is made by one person in their own time, so there is no guaranteed response time and no paid bounty. Every report is read. If the problem is confirmed, it is fixed in a new release, and you are credited in the release notes if you want to be. Please keep the details private until that release is out.

## What counts

Examples of problems worth reporting:

- Margin deletes or moves files, sends, buys, installs or types a password **without asking first**
- a web page, document or anything else on the screen tricks Margin into getting past that question
- API keys, screenshots, recordings or history can be read or sent somewhere they shouldn't be
- the microphone is open or the screen is captured when it shouldn't be
- importing a skill writes files outside its own folder or runs a script
- content shown by Margin, such as an answer, a drawing or a PDF, runs code on the PC

These are not security problems in Margin:

- wrong answers, or a harmless click in the wrong place: please [open an issue](https://github.com/Lotfi-2007/margin/issues)
- the Windows SmartScreen warning: the installer isn't signed yet
- attacks that need malware or another person already in control of your Windows account
- problems in DeepSeek or Deepgram themselves: please report those to them

## Staying safe

- Download Margin only from [this repository's releases](https://github.com/Lotfi-2007/margin/releases), and compare the SHA256 in the release notes.
- Read what Margin is about to do before you click Allow.
- Import skills only from people you trust.
- If an API key may have leaked, delete it on the provider's website and create a new one.
