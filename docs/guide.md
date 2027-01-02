# How to use Quantshell Praxis

The [README](../README.md) says what Praxis is, how to start it, and what has been tested.

## Use it

1. Install at least one of these programs and sign in: [Claude Code](https://code.claude.com), [Codex](https://github.com/openai/codex), [Grok Build](https://docs.x.ai/build/overview) or [Mistral Vibe](https://github.com/mistralai/mistral-vibe). The start page shows the steps. For NVIDIA's models, see [Use NVIDIA's models](#use-nvidias-models).
2. Press **Choose a project** and pick a folder. If the folder does not use git, the page offers to set it up.
3. Choose what to review, and press **Start the review**. Models and limits are under **More options**.
4. In the report, tick what you want to settle, and press **Fix**.

To start from any project in a terminal, run `npm link` once in this folder. Then run `quantshell-praxis` in the project. `quantshell-praxis check` tests the programs and the sandbox.

Praxis finds the AI programs on your computer, and starts one for your account only after you choose it: press **Use** on the page, or run `quantshell-praxis use claude`. From then on it asks that program for your sign-in state and your allowance, at each start and every five minutes. **Stop using** ends this. Usage reports, crash reports and session traces to the makers are switched off for every program that Praxis starts, also with your own settings.

Agents use your own accounts, so jobs use your allowance or your credit. Start with a small job.

## Review your code

In a swarm review, many small agents look at one thing: your changes, a commit, a branch, a file, a picture, pasted text or the whole project.

- Each agent looks from one angle, such as security or missing tests. It works alone and never sees what the others found.
- Your main agent then puts the same findings together. Praxis counts from the findings themselves how many agents said each one, and shows where they do not agree. A finding that the main agent leaves out is still shown.
- The agents only read. They get a copy without files that can hold secrets, and a request to do more is refused.
- Each important finding then gets a second look: one more agent, which did not make the finding, opens the place and tries to show that it is wrong. It runs on another service if you chose more than one. Its answer stands beside the finding, and nothing is taken away.
- You choose the agents, at most 500, and the most tokens before it starts. Agents stop at 80% of that limit, so that the report can still be made. An answer that is on its way can go over the limit a little.
- You choose one model for the many agents, and another for the report and the second looks. At first the many use a small one: `haiku` for Claude and `gpt-6-luna` for Codex. Grok and Mistral use their usual model.
- With more than 30 agents it is a megaswarm. The project is split into parts, and the agents work in teams with a leader. Eight agents run first. You see what they used, and you decide whether the rest starts. As many run at once as you, your computer and the services allow. You can stop one or all, and continue after a restart. The page has one line for each agent, with those that need you first.

## Fix what the review found

1. Tick the findings that you want to settle. The important ones and those worth a look are ticked already, except where the second look says that the finding is wrong. You can add a line for the agents, for example what must stay as it is.
2. Press **Fix**. A lead agent opens each place and plans the repairs, and workers make them. A finding can be wrong. Then the agents change nothing for it, and say why.
3. Look at the result, and accept it, ask for a change, keep it as a branch, or discard it. If a part of the plan isn't finished, you can try that part again or use only what is finished.

The report then shows which findings are fixed. **Save for later** keeps a finding in the list at the left.

**If you have changes that are not committed,** the agents start from your files as they are now, without files that can hold secrets. The fix comes back as changes in your files, and Praxis commits nothing. If you changed files while the agents worked, Praxis joins your changes with the fix, runs the tests again and asks you once more. If both changed the same place, your files stay as they are.

**If everything is committed,** the fix is merged into your branch as one commit.

A review of pasted text or of a file from outside the project has no **Fix** button. There, **Make this a job** puts a finding into the form for a job.

## Review a pull request

On the **Repository** page, open **Pull requests** and press **Review it**. Praxis switches to the branch of the pull request and fills in the form.

## Give agents another job

Under the review form, press **Give agents a job**, describe the change, and press **Make a plan**.

1. The lead reads the project and makes a plan. Nothing starts until you accept it, unless you let Praxis approve safe steps. A fix starts at once, because you have already chosen the findings.
2. Each worker gets one task and its own copy of the project.
3. The copies are combined one at a time. The lead settles conflicts.
4. Your tests run, and the lead checks the whole result.
5. You see every changed line, in one column or side by side. You can also edit a file there, with the old text beside it. Then you merge it, keep it as a branch, ask for a change, or discard it.

You can send a message to an agent while it works. A stopped job can continue later.

## Let Praxis approve for you

At the top of the page you choose what Praxis may approve. It counts at once, also for jobs that run now, and it stays until you change it. In a terminal, add `--approve ask`, `safe` or `good`.

| Choice | What it does |
| --- | --- |
| **Ask me each time** | You answer everything. This is the choice at the start. |
| **Approve safe steps** | Praxis starts the plan. It lets Claude search the web, delete files with a plain `rm`, `rmdir` or `unlink` inside an agent's own copy, and run a command that Claude could not read well but the sandbox holds, such as one that writes a file. A command that names git, the network or other programs of the system still asks. |
| **Approve good results too** | Praxis also merges a result into your branch, if it passes every rule below. |

A result is good when all of this is true:

- Your tests ran and passed, every part of the plan is finished, and your goal is reached if you gave one.
- No agent has a concern, and no module found more than a small thing.
- It changes at most 20 files and 600 lines, all of them text.
- It touches no file that can hold a secret, no settings of the project, its packages, its build or its agents, no scripts or database changes, and no line of a test that was there before. New tests are fine.
- Everything in your project is committed, and your branch got no newer work while the job ran.

If one is not true, the result waits for you and says why. These always ask you: leaving the sandbox, the network, web pages, files outside the copy, servers, your screen, questions from agents, the rest of a megaswarm, and the result of a scheduled job. After 30 steps in one job, Praxis asks again. It never pushes.

The job lists the steps under **Approved for you**. To take back a result, open **Repository**, then the history, and press **Reverse it**.

These rules check facts. They cannot tell whether a change is right, so read what was merged.

## The hive

The page shows your project as a hive.

| In the picture | What it is |
| --- | --- |
| A comb | Your project, the branch of one worker, or the combined result |
| A cell | One file. In a large project, a folder |
| A dashed cell | The plan names this file, but nobody has changed it |
| A filled cell | The file is changed |
| A closed cell | The file is part of your project |
| The queen | Your main agent. She plans, combines and checks |
| A bee in a cell | This agent is at this file now |
| A dance | This agent sent a message. It points to the agent that gets it |
| A bee that carries something | The work of this branch goes into the combined result |

Press a cell, a bee or the name of a comb to read more. **View** has three choices: the hive, the hive with flat bees for slower computers, and a plain picture. The page changes to flat bees by itself if the hive is slow. If your system asks for less motion, the bees do not walk or fly.

**Look**, at the bottom left, has three choices: Light, Dark and Classic, which is the first blue look. In Light and Dark, amber is the colour of Praxis, green means that something passed, red means an error, and a filled mark with **!** means that an agent needs you.

## Modules

A module adds tools for agents, a check of each result, angles for a swarm review, or a page of its own. It is a small folder, and Praxis itself does not change. Open **Modules**, look at what a module adds and may use, and turn it on. It runs behind a wall: no network, no access to your home folder or keys, and only the copy of the project that it asked for.

**Make a module** opens a separate project with a guide and an example, where your agents can build one. The format is in [modules.md](modules.md), and `modules/loose-ends/` is a working example.

Under **Ready to add**:

- **Private details** finds keys, passwords, email addresses, home folders and private network addresses in changed files. It names the place and never repeats what it found. It can miss one, so look yourself before you publish.
- **Smart contracts** adds twelve angles for code that holds money on a blockchain. It is a first look, and no replacement for an audit.
- **Loose ends** finds debug output, skipped tests and unfinished merges.
- **Stress test** plays back a recorded load test on a honeycomb.

In a terminal: `quantshell-praxis modules`.

## What agents know, and jobs for later

- An agent can suggest a fact about your project, for example how to run its tests. It waits under **What agents know**. Other agents get it only after you keep it. You can change it, remove it, or write facts of your own.
- **Save for later** keeps a job in the list at the left until you start it.
- In a terminal: `quantshell-praxis knows`, then `knows keep ID` or `knows forget ID`.

## Models, goals and jobs at a time

- **Models:** under **More options**, choose the model and the effort for your main agent, and for each service that builds. The next job starts with the same choice. For Grok and Mistral you type the name of the model.
- **It is done when:** write how you will know that the job is done. At the end another agent, which only reads, checks this. If it is not true yet, the work goes back to the lead, up to three times. You see the answer beside the result. From a terminal, use `--goal "TEXT"`.
- **Go on from this job:** the next job gets to know what the last one did, what you decided about it, and which problems remained.
- **Schedule:** run a job once, every day, from Monday to Friday, or every week. It starts only while Praxis is open on that project and the computer is awake. If it is more than an hour late, it does not start by itself, and you choose **Run it now** or **Skip**. You always accept the result.

## Pictures and files for a job

Drop pictures or other files on the job, paste them, or press **Add pictures or files**. Each agent gets a copy to look at. They do not become part of your project.

Commands of agents cannot read your home folder. If the tests need a folder there, add it in `~/.quantshell-praxis/config.json`, for example `"reads": ["~/datasets"]`. Places that keep sign-ins stay closed.

When an agent needs you or a result is ready and you are not at the page, your computer shows a notice. To stop these, put `"notify": false` in `~/.quantshell-praxis/config.json`.

## Several jobs, and jobs that go on later

Up to three jobs can run at once. Each has its own copies and its own branch, and the list at the left shows which one needs you. **Stop this job** ends one, and **Stop all** ends them all. When you merge a result after another job changed your branch, the lead first brings the new work in and runs the tests again.

If Praxis closes or the computer restarts, open the project again and press **Continue** under **Not finished**. The agents go on from the last saved step. After a lost connection, an agent tries again three times, over about five minutes.

## Pictures, pages and recordings

The result shows each changed picture, page and recording, with the earlier version beside it. Agents can also show you things that are not files of the project, such as three logos to choose from. Press **Choose this** or **Comment**, add what you want, and press **Change the result**.

An agent can draw in code, for example an SVG or a page, look at it, correct it and look again. This needs the browser tool. Pages from agents run apart from Praxis. They can load only files of the job, and not the internet.

## Research, in practice only

In **Practice**, press **Practise research with 96 agents**. The agents read 24 saved web pages, each from four angles: what the page reports, what speaks against the idea, how it was measured, and who says it. The pages are made up for practice.

- Each finding must name its page and copy the exact words that show it. Praxis looks for these words in the saved page. If they are not there, it refuses the finding.
- The report shows the words, title, date and address of each page behind a finding, and where pages do not agree.
- Praxis checks that the words are in the page. It cannot check that the page is right.

Research on the real web is not in this version.

## Tools

| | |
|---|---|
| From each AI program | Read, search and edit files, and search the web. Claude and Codex also run commands. |
| From Quantshell Praxis | Commands for Grok, Mistral and NVIDIA, shared to-do list, messages between agents, questions to you, notes for later jobs, test runs, plans and reviews. |
| Browser, if you turn it on | Open pages, click, type, and take pictures of them. You see the latest picture beside the agent. |
| Screen control, if you turn it on | See and use one app that you allow. You see the latest picture beside the agent. |
| With **Use my own skills, hooks and connectors** (or `--inherit`) | Your own settings, hooks, skills and connectors (MCP servers). |

## If something fails

Open **Help** and press **Make a report**, or run `quantshell-praxis report`. The report has the versions, your system and the error. It leaves out your code, jobs, keys and file paths. You see all of it, and can change it, before you save it as a file. Praxis sends nothing.

## Use a newer version

Get the newer source, for example with `git pull`, and start it. If an older one is open and no job runs, the newer one takes its place. Your jobs and settings are in `~/.quantshell-praxis`, outside the program, so they stay. Before a new version starts for the first time, Praxis keeps a copy of your settings in `backups`.

Praxis does not look for newer versions by itself.

## Use an API key

You can use your own key for any service, for example:

```
quantshell-praxis key claude
```

The names are `claude`, `codex`, `grok`, `mistral` and `nvidia`.

Your system asks for the key and saves it in its keychain. To take it from the environment instead, add `--env`. The variables are `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`, `MISTRAL_API_KEY` and `NVIDIA_API_KEY`. To go back to your signed-in account, add `--remove`. Quantshell Praxis never writes a key to a file or a log, and hides it from the commands that agents run in the sandbox.

A key costs money. Claude reports the cost, so a job stops at $5. The others do not, so a job stops at 2 million tokens. Grok and Mistral use this limit without a key too. Change these with `--cost` and `--tokens`. Agents are checked once a second, so a job can go a little over its limit.

## Use NVIDIA's models

NVIDIA lets people try many open models with a key from [build.nvidia.com](https://build.nvidia.com). Install Mistral Vibe, which runs them, and save your key. The model is `z-ai/glm-5.3-flash`. To use another one, add `--model nvidia=NAME`.

**Do not use it on private or confidential code.** NVIDIA's [trial terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf) allow tests and evaluation, not production. NVIDIA can keep what agents send and use it to improve its products. For this reason, it is never chosen for you.

## Add the browser

```
quantshell-praxis browser
```

This installs [Playwright MCP](https://github.com/microsoft/playwright-mcp) by Microsoft from npm. It also needs Google Chrome. Then choose **Use a browser** in **More options**, or add `--browser`. The page can also install it for you.

Each agent gets its own empty browser, without your sign-ins. You are asked before an agent sees each site, before it types on a site that is not on your computer, and before it starts your project's server. These questions are not a wall: a page that you allow can load parts from other sites.

## Let agents use an app on your screen

```
quantshell-praxis screen
```

This installs [Cua Driver](https://github.com/trycua/cua) from GitHub (macOS 14 or later, and Linux). It is off until you choose **Use apps on my screen** for a job, or add `--screen`.

- You allow each app. An agent sees and controls only the windows of that app.
- You check each step. You can also choose to check only serious steps: those that can pay, send, change, delete or agree. Praxis finds them by the English names of buttons and menus, so it can miss one. Do not use that choice for an app where a mistake costs you.
- Terminals, browsers, code editors, password managers, file managers and system settings are never allowed, because an agent could use them to get around the other rules.
- While an agent uses an app, the page has a red bar at the top. **End screen use** ends it at once, for the whole job.
- It works in the background, so you keep your pointer and keyboard.

On a Mac, a little bee in the agent's colours sits on the window that the agent uses, and flies to each control before the agent uses it. Your own pointer does not change. The bee is a drawing in a window that lets every click through.

The first time, macOS asks you to allow Accessibility and Screen Recording for the app that runs Quantshell Praxis, for example Terminal. These are wide permissions. Turn them off in System Settings, Privacy & Security, when you do not need them.

## Use git and GitHub

Press **Repository** at the top of a project.

- **Changes:** see each changed file, choose the files, and commit. You can also discard changes (a copy is kept in `~/.quantshell-praxis/discarded`) or put them aside for later. Files that can hold a secret are not chosen for you.
- **History:** read each commit, undo the last one before you push it, or reverse an older one.
- **Branches:** make, switch, merge, rename and delete them. If a merge has a conflict, nothing changes until you choose to resolve it.
- **GitHub:** clone, publish, fetch, pull and push. See pull requests and their checks, open one, or switch to its branch. You can give an open issue to the agents as a job.

Nothing is sent before you see what goes where and press the button. There is no forced push. Agents cannot use this page.

To connect GitHub, install its own program, [gh](https://cli.github.com), and run `gh auth login`. Your sign-in stays there. Fetch, pull and push also work without it, if git can already reach your remote, and with other remotes than GitHub.

Git hooks do not run here, and projects with Git LFS must be pushed from a terminal.

## Your main agent

Your main agent is the lead. You can change its name, look and standing instructions. They are kept in `~/.quantshell/agent.json`, which other Quantshell apps can use. See [agent-file.md](agent-file.md).
