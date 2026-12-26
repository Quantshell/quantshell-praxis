# How to contribute

Thank you for your help. This is a preview that is updated now and then, so an answer can take some time.

- **A fault:** open an issue. In Praxis, open **Help**, press **Make a report** and add the result. Read it first: you decide what it says.
- **An idea:** open an issue before you write much code. Many ideas fit better as a [module](docs/modules.md), which needs no change to Praxis.
- **A security problem:** see [SECURITY.md](SECURITY.md).

## Change the code

You need Node 20 or later. There are no dependencies and no build step.

```
npm test
```

The tests run whole jobs with scripted agents. They use no AI and no account. Tests for `claude`, `codex`, `grok`, `vibe`, the browser and the screen are skipped if those are not installed.

- Keep it free of dependencies.
- Each AI program is one file in `src/programs`. The page is in `web`.
- Add a test for what you change. Use made-up data only: never a real key, account, clipboard or keychain.
- Never weaken an approval, a limit or the sandbox without saying so clearly in the pull request.
- Write short, plain sentences in the page and the documents.
- Copy code from another project only if its licence allows it, and add its notice to [THIRD_PARTY.md](THIRD_PARTY.md).

By sending a change, you agree that it is under the Apache License 2.0. The drawings, the logo and the names have [their own rules](ART-LICENSE.md), so please do not send changes to them.
