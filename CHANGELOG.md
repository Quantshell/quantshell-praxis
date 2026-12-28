# Changes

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
