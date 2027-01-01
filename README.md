# Quantshell Praxis: code review by swarm

**Send a swarm of AI agents to review your code, then have them fix what they find.**

Many small agents read your changes, a branch or the whole project. Each one works alone and looks from its own angle, such as security, edge cases or missing tests. Praxis puts the same findings together, counts how many agents said each one, and gives every important finding a second look. You choose what to fix, and you approve each fix before it goes into your code.

Praxis runs on your computer, is free and open source, and works with Claude, Codex, Grok, Mistral and NVIDIA's models.

*Status: preview. Run only a few times with a real AI service; see [what has been tested](#what-has-been-tested).*

![A review at work. Each bee is an agent, and each one looks from its own angle](docs/looking.png)

<sub>Pictures: the practice project that comes with Praxis.</sub>

## Review

- **Review what you like:** your uncommitted changes, the last commit, a branch, one file or the whole project. Documents and designs work too.
- **Independent answers.** No agent sees what the others found, so when several agree, it means something.
- **A second look.** For each important finding, one more agent opens the place and tries to show that the finding is wrong. You see its answer beside the finding.
- **Your angles.** Use the ones that come with Praxis, write your own, or add more with a module.
- **From 1 agent to 500.** A large review splits the project into parts, and works in teams. Eight agents go first, so you see what they used before you start the rest.
- **Reviewers only read.** They get a copy without files that can hold secrets, and a request to change something is refused.

![The report: each finding, its second look, and how many agents said it](docs/report.png)

## Fix

Tick the findings that you want to settle, and press **Fix**. Agents repair them in their own copies of your project, with the smallest change that works. Your tests run, a lead agent checks each finding again, and you see every changed line. Nothing goes into your code before you accept it.

This works for code that you have not committed yet, too: the fix comes back as changes in your files, next to your own, and you decide what to commit.

![A fix for three findings: the tests pass, and every changed line is shown](docs/fix.png)

## And more

- **See what every agent does.** Your project is a hive: each comb is a branch, each cell is a file, and each bee is an agent. When a bee moves, that agent did something. There is a plain view too.
- **Use all your AI services together.** Choose a small model for the many reviewers and a stronger one for the report. Your allowance stays in view at the top of the page.
- **Work with git and GitHub** on one page: changes, history, branches, pull requests and issues. Press **Review it** beside a pull request, and a swarm reads what it changes.
- **Approve less by hand, if you want.** Let Praxis approve safe steps, or also small results that pass every rule. It is off until you choose it, and it never pushes.
- **Add modules** with tools, checks and review angles. Each one runs behind a wall, with no network and no access to your home folder.
- **Give agents a job.** The same agents can also make a change that you describe.

The [guide](docs/guide.md) describes each part. The [list of changes](CHANGELOG.md) says what is new.

## Start it

You need a Mac or Linux computer, git, and [Node](https://nodejs.org) 20 or later. There is nothing else to install and no build step. On Linux, also install [bubblewrap](https://github.com/containers/bubblewrap), for the sandbox, and `secret-tool` (package `libsecret-tools`) if you want to save an API key. On a Mac without Node, the start file `Quantshell Praxis.command` offers Node in its own folder.

Get the source with `git clone`. Then, in its folder:

```
node bin/quantshell-praxis.js --choose
```

Your browser opens the start page. Press **Try practice first**, then **Start the review**. When the report is there, press **Fix**. Practice uses a small example project, needs no account and costs nothing.

To review your own code, install and sign in to at least one of [Claude Code](https://code.claude.com), [Codex](https://github.com/openai/codex), [Grok Build](https://docs.x.ai/build/overview) or [Mistral Vibe](https://github.com/mistralai/mistral-vibe), or use an API key. The [guide](docs/guide.md#use-it) has the steps.

On a Mac, `git clone` works better than **Download ZIP**, because macOS blocks start files that a browser downloaded.

## Your accounts and keys

Praxis starts each maker's own program, or uses your API key. It does not read or store your sign-ins. Until you press **Use** for a service, Praxis only looks whether its program is on your computer, and asks it nothing. It also switches off the usage and crash reports that these programs send to their makers. What an agent reads and writes still goes to the service that you chose. Each service has its own rules for tools like this one, so check them for your plan. This was our reading on 1 January 2027:

| Service | What to know |
| --- | --- |
| Claude | An API key is the clearer route. For Pro and Max plans, read Anthropic's [rules](https://code.claude.com/docs/en/legal-and-compliance). |
| Codex | OpenAI's [documentation](https://developers.openai.com/codex/app-server) allows local and open-source tools to use a ChatGPT plan, but not commercial or hosted ones. |
| Grok | Praxis can't use version 2 of Grok Build yet, because that version does not keep to the tools that Praxis allows. xAI's [guide](https://docs.x.ai/build/cli/headless-scripting) shows other programs how to start Grok Build with your sign-in or a key. Its [policy](https://x.ai/legal/acceptable-use-policy) forbids automated access that it has not authorised. |
| Mistral | Use an API key. Mistral's [terms for its personal plans](https://legal.mistral.ai/terms/row-consumer-terms) forbid combining them with products that are offered to others, unless Mistral agrees in writing. |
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

- Reviewers only read. Agents that fix or build work in copies outside your project folder. Your project changes only when you accept the result, or when you let Praxis accept small ones that pass its [rules](docs/guide.md#let-praxis-approve-for-you).
- Commands run in a sandbox that blocks writing outside the copy. A server that an agent starts for the browser runs without it, so read the command before you allow it.
- Claude asks you before it deletes files or pushes. You can let Praxis approve deletions inside an agent's own copy. Codex asks before it leaves its sandbox, but it can delete files inside its own copy without a question. For Grok, Mistral and NVIDIA, their own shell is off. Commands go through the sandbox of Quantshell Praxis, and you are asked before one leaves it.
- **Stop all** (Command or Ctrl and the full stop key, or Ctrl+C in the terminal) stops every agent and command.
- Limits: 2 workers at a time, 20 minutes for each agent, 90 minutes for each job, and $5 where the program reports a cost. See `quantshell-praxis --help`.
- Logs, copies and notes are in `~/.quantshell-praxis`. Known kinds of keys and passwords are removed from logs.
- Agents can be wrong. Read the changes before you merge them.

## What has been tested

| Part | Tested on | Still to do |
| --- | --- | --- |
| Reviews | Linux and a Mac, with scripted agents; two with Claude on a Mac, one of them of Praxis itself | Megaswarms with real AI, and every other service |
| Fixes | Linux and a Mac, with scripted agents; one small fix with Claude on a Mac | Large fixes with real AI |
| Building, restarts | Linux and a Mac, with scripted agents | Real AI models |
| Claude Code, Codex, Mistral Vibe | Linux and a Mac, the real programs with a test server | Real accounts, except Claude |
| Grok Build | Version 1 on Linux, with a test server | Version 2, which Praxis refuses for now |
| Sandbox, and the wall around modules | Linux and a Mac | |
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
