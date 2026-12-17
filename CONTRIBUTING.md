# Contributing to Margin

Thanks for wanting to help! Margin is made by one person in their own time, so answers can take a while, and not every idea or change will fit.

## Report a bug or suggest an idea

[Open an issue](https://github.com/Lotfi-2007/margin/issues/new/choose) and pick the form that fits. Issues are public, so remove API keys, private messages and other personal details first.

Found a security problem? Please don't open an issue. Follow the [security policy](SECURITY.md) instead.

## Change the code

**For anything bigger than a small fix, open an issue first**, so you don't spend time on something that can't be merged.

1. Fork the repository and make a branch for your change.
2. Set it up with the steps under [Development](README.md#development). You need Windows 10 or 11, and your own DeepSeek key to try the AI (plus a Deepgram key for voice).
3. Make your change. Keep it to one topic and follow the style of the code around it.
4. Add or update a test when you change how something works. Tests sit next to the code, as `name.test.ts`.
5. Check it:

   ```bash
   npm test
   npm run typecheck
   ```

6. Try it in the running app, then open a pull request and fill in the template.

## Rules that don't change

- **Margin asks first** before it deletes or moves files, sends messages, buys, installs software, changes system settings or types into a password field. A change must not weaken this.
- **Private things stay private.** Don't save screenshots, don't log keys, and don't send data to any new service without talking about it in an issue first.
- **Use made-up data** in tests and pictures: no real names, messages or keys.
- **New packages** need a license that works with GPL-3.0. If you copy code from another project, add its notice to [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## License

Margin is licensed under [GPL-3.0](LICENSE). By contributing, you agree that your contribution is shared under the same license, and you confirm that you have the right to share it.
