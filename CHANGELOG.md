# Changes

## 0.8.0-preview.23

- What agents write is easier to read. Code, bold text, headings and lists now look like that on the page, in place of their Markdown marks. What an agent asks permission for is still shown exactly as it is.

## 0.8.0-preview.22

**Praxis can approve for you, if you want.** Choose it at the top of the page, or with `--approve`. At first it asks you about everything, as before.

- **Approve safe steps:** it starts plans, lets Claude delete files inside an agent's own copy, and lets it search the web.
- **Approve good results too:** it also merges a result when the tests pass, no agent has a concern, and the change is small and touches no settings, packages, existing tests or secrets. You can take it back on the repository page.
- Everything else still asks you, and Praxis never pushes. Each job lists what was approved, and says why a result waits for you. The [guide](docs/guide.md#let-praxis-approve-for-you) has every rule.

Two more modules are ready to add:

- **Private details** finds keys, passwords, email addresses and home folders in changed files before you share them.
- **Smart contracts** has twelve review angles for code that holds money on a blockchain.

Also in this version:

- The button that starts a review is in the first part of the form. Models and limits are under **More options**.
- Angles from each module you add stand together, and one press chooses them all.
- The form suggests how many parts suit your project. This did not work before.
- It lists only the AI services that you chose to use.
- The title no longer gets lost on a narrow screen.

## 0.8.0-preview.21

**About your AI services.** Up to preview 20, Praxis asked an installed Claude Code or Codex for your sign-in state and allowance when it opened, before you chose a service. It also left the makers' own usage reporting on. Praxis itself collected nothing.

From this version, Praxis asks nothing until you choose a service, and it switches those reports off. To stop it now, close Praxis or update.

After the update:

- Press **Use** once for each AI service that you want Praxis to use, or run `quantshell-praxis use claude`. A service that you named in your settings, or that has a key saved with Praxis, needs no choice.
- Scheduled jobs wait until you have done this.
- **Stop using** ends it for a service.

What an agent reads and writes still goes to the service that you chose, because that is how it answers.

Also in this version: the stress test module says "at once" only when every wallet sent its transaction within a second.

## 0.8.0-preview.20

- A job that you stop keeps every part when you continue it.
- A result with an unfinished part is never called accepted. You can try the part again, or use only what is finished.
- A module can add a page. The stress test module is the first one.

## 0.8.0-preview.18

- Reviewing comes first. Tick the findings that you want to settle, and press **Fix**.
