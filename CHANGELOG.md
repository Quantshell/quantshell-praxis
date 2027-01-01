# Changes

## 0.8.0-preview.25

This version repairs two security faults. Please update, above all on a Mac.

- **On a Mac, an agent could approve its own requests.** A command in the sandbox could read the address of the page, which holds its secret, and reach the page. This included the project's tests, which an agent can write. Now a command sees nothing in the folder of Praxis except its own copy, and it cannot reach the page. On Linux, a command could read the address but not reach the page.
- **Reviewers could read committed files that can hold secrets,** such as a committed `.env`, although the README said that they could not. Those files are now left out of their copy and of the difference that they read. An agent that builds still gets committed files as they were committed, but not your newer changes in such a file.
- The browser of an agent never opens the page of Praxis.
- The page connects again by itself after an error. Before, it stopped until you loaded it again.

## 0.8.0-preview.24

Claude repaired real findings in a small project, and then reviewed the whole code of Praxis. This version repairs what both showed.

- `quantshell-praxis modules add` works again. It stopped with an error before its question.
- Two modules can no longer take each other's tool calls when their tool names are the same.
- A module sees only Node itself and its libraries. Before, it could read the folder around Node, which on some computers is the home folder.
- **Approve safe steps** now covers commands that Claude asks about only because it can't read them well, such as one that writes a file. The sandbox still holds them. A command that names git, the network or other programs of the system still asks you.
- A damaged schedule, a damaged job, a full disk or an AI program that is gone now gives a clear message, and doesn't stop the other jobs.
- Praxis does not start version 2 of Grok Build. That version gives an agent its shell and write tools even where Praxis leaves them out, so a reviewer could have changed files.
- The advice on plans and API keys follows the makers' terms of January 2027. For Mistral, use an API key.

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
