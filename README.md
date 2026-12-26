# Quantshell Praxis, the swarm manager

**Give one job to a team of AI agents, and watch them build it.**

A lead agent plans the job. Workers build the parts side by side, each in its own copy of your project. The lead puts the parts together, runs your tests, and gives you one result to approve. Praxis runs on your computer, is free and open source, and works with Claude, Codex, Grok, Mistral and NVIDIA's models.

*Status: preview. Not yet run with real AI models; see [what has been tested](#what-has-been-tested).*

![A job in Praxis. Each comb is a branch, each cell is a file, and one agent asks before it runs a command](docs/build.png)

<sub>Pictures: the practice project that comes with Praxis.</sub>

## What it does

- **See what every agent does.** Your project is a hive: each comb is a branch, each cell is a file, and each bee is an agent. When a bee moves, that agent did something. Press it to read more. There is a plain view too.
- **Use all your AI services in one job.** Choose the service and the model for the lead and the workers. Your allowance stays in view at the top of the page.
- **Stay in charge.** You accept the plan before work starts, and your branch changes only when you press **Merge**. One key stops everything.
- **Send a swarm.** Up to 500 small agents review your code, a document or a design, each alone and from its own angle. Praxis counts how many found the same thing, and a second agent checks each important finding.
- **Do your git work in the same place.** Changes, history, branches, pull requests and issues are on one page. Give an open issue to your agents as a job.
- **Make it yours.** Modules add tools, checks and review angles without a change to Praxis. Each one runs behind a wall, with no network and no access to your home folder.
- **Go further when you want to.** Agents can use a browser, or one app on your screen that you allow. Run several jobs at once, put jobs on a schedule, and continue them after a restart.

![The result of a job, ready to review and merge](docs/review.png)

![The report of a swarm review: each finding, how many agents said it, and the second look](docs/swarm.png)

The [guide](docs/guide.md) describes each part.

## Start it

You need a Mac or Linux computer, git, and [Node](https://nodejs.org) 20 or later. There is nothing else to install and no build step. On Linux, also install [bubblewrap](https://github.com/containers/bubblewrap), for the sandbox.

Get the source with `git clone`. Then, in its folder:

```
node bin/quantshell-praxis.js --choose
```

Your browser opens the start page. Press **Try practice first** for a full tour on a small example project. It needs no account and costs nothing.

For a real job, install and sign in to at least one of [Claude Code](https://code.claude.com), [Codex](https://github.com/openai/codex), [Grok Build](https://docs.x.ai/build/overview) or [Mistral Vibe](https://github.com/mistralai/mistral-vibe), or use an API key. The [guide](docs/guide.md#use-it) has the steps.

On a Mac, `git clone` works better than **Download ZIP**, because macOS blocks start files that a browser downloaded.

## Your accounts and keys

Praxis starts each maker's own program, or uses your API key. It does not read or store your sign-ins. Each service has its own rules for tools like this one, so check them for your plan. This was our reading in December 2026:

| Service | What to know |
| --- | --- |
| Claude | An API key is the clearer route. For Pro and Max plans, read Anthropic's [rules](https://code.claude.com/docs/en/legal-and-compliance). |
| Codex | OpenAI's [documentation](https://developers.openai.com/codex/app-server) allows local and open-source tools to use a ChatGPT plan, but not commercial or hosted ones. |
| Grok and Mistral | Both makers document the protocol that Praxis uses. Read the terms of your plan. |
| NVIDIA | A free trial for tests and evaluation. NVIDIA can keep and use what agents send, so use it for public code only. |

With an API key, a job stops at $5 where the service reports a cost, and at 2 million tokens where it does not. You can change both.

## Allowance

| Service | What it reports |
|---|---|
| Claude, with a subscription | Share used, and reset time, from Claude Code's own `/usage` report |
| Codex, with a ChatGPT plan | Share used, and reset time, from Codex's own app server |
| Grok, Mistral and NVIDIA | Nothing that another program can read. The page says "not reported". |
| Any service, with an API key | There is no allowance. |

The page also shows the tokens that a job used, and the cost if it is reported.

Quantshell Praxis does not read or store your sign-ins.

## Safety

- Agents work in copies outside your project folder. Your branch changes only when you press Merge.
- Commands run in a sandbox that blocks writing outside the copy. A server that an agent starts for the browser runs without it, so read the command before you allow it.
- Claude asks you before it deletes files or pushes. Codex asks before it leaves its sandbox, but it can delete files inside its own copy without a question. For Grok, Mistral and NVIDIA, their own shell is off. Commands go through the sandbox of Quantshell Praxis, and you are asked before one leaves it.
- **Stop all** (Command or Ctrl and the full stop key, or Ctrl+C in the terminal) stops every agent and command.
- Limits: 2 workers at a time, 20 minutes for each agent, 90 minutes for each job, and $5 where the program reports a cost. See `quantshell-praxis --help`.
- Logs, copies and notes are in `~/.quantshell-praxis`. Known kinds of keys and passwords are removed from logs.
- Agents can be wrong. Read the changes before you merge them.

## What has been tested

| Part | Tested on | Still to do |
| --- | --- | --- |
| Jobs, swarm reviews, restarts | Linux, and earlier previews on a Mac, with scripted agents | Real AI models; this version on a Mac |
| Claude Code, Codex, Grok Build, Mistral Vibe | Linux, the real programs with a test server | Real accounts; a Mac |
| Sandbox, and the wall around modules | Linux, and earlier previews on a Mac | |
| Git and GitHub | Real git, and a stand-in for GitHub | A real GitHub account |
| Screen control | A virtual Linux screen | A Mac |
| Keychain, folder window, bee over an app | | A Mac |

The Mac has Apple silicon and macOS 27. Windows is not supported.

## Take part

Faults, ideas and modules are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). For a security problem, see [SECURITY.md](SECURITY.md) and do not open an issue.

## Licence and credits

The code is under the [Apache License 2.0](LICENSE).

The bees, the logo and the names belong to Quantshell. You can share them unchanged as part of Praxis, but not use them for another product. See [ART-LICENSE.md](ART-LICENSE.md).

Some parts are adapted from [Overstory](https://github.com/jayminwest/overstory) by Jaymin West (MIT). The fonts are IBM Plex Sans and IBM Plex Mono (SIL Open Font License). The full notices are in [THIRD_PARTY.md](THIRD_PARTY.md).

Quantshell Praxis is not made or approved by Anthropic, OpenAI, xAI, Mistral, NVIDIA or GitHub.
