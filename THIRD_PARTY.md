# Third-party work in Quantshell Praxis

Quantshell Praxis has no npm dependencies. It includes the work below.

## Overstory

Secret redaction (`src/redact.js`) and the steps for combining branches (`src/merge.js`) are adapted from [Overstory](https://github.com/jayminwest/overstory).

```
MIT License

Copyright (c) 2026 Jaymin West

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

## IBM Plex

The fonts `web/plex-sans.woff2` (IBM Plex Sans) and `web/plex-mono-*.woff2` (IBM Plex Mono) are [IBM Plex](https://github.com/IBM/plex), Copyright © 2017 IBM Corp. with Reserved Font Name "Plex", under the SIL Open Font License 1.1. They are IBM's own files, not changed. The licence is in `web/plex-LICENSE.txt`.

## Programs that you install yourself

Quantshell Praxis starts the `claude`, `codex`, `grok` and `vibe-acp` programs on your computer. It does not include them. Your use of them is under their makers' terms. Quantshell Praxis is not made or approved by Anthropic, OpenAI, xAI, Mistral or NVIDIA.

The browser tool is [Playwright MCP](https://github.com/microsoft/playwright-mcp), Copyright Microsoft Corporation, Apache License 2.0. It is installed from npm only when you ask for it.

Screen control is [Cua Driver](https://github.com/trycua/cua) 0.86.0, Copyright (c) 2025 Cua AI, Inc., MIT License. It is downloaded from GitHub only when you ask for it, and checked against a known checksum. Its usage reports are turned off. Its optional visual extension, which has another licence, is not installed.
