# Third-party notices

Margin is licensed under the GNU General Public License, version 3 (see [LICENSE](LICENSE)). The parts below come from other people and keep their own licenses.

## Supertonic 3 voice model

The voice files in `resources/tts` are made by Supertone and are covered by the OpenRAIL-M license, not by Margin's. They are not in this repository: `scripts/fetch-tts.cjs` downloads them, and the license comes with them as `resources/tts/LICENSE`.

## Supertonic Node.js reference

`src/main/voice/tts/engine.ts` is ported from [supertone-oss-archive/supertonic](https://github.com/supertone-oss-archive/supertonic).

```
MIT License

Copyright (c) 2025 Supertone Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## npm packages

The packages Margin uses are listed in `package.json`. Each one has its license in its own folder under `node_modules`.
