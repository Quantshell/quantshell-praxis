# Security

Quantshell Praxis runs AI agents and commands on your computer, so we take security problems seriously.

## Report a problem

Please do **not** open a public issue. On GitHub, open the **Security** tab of this repository and press **Report a vulnerability**. Only you and the maintainers can see the report.

Say which version you use, your system, what happens, and how to repeat it. Do not send keys, passwords or private code. This is a small project, so an answer can take some days.

Only the newest version gets repairs.

## What counts

For example, a way for an agent, a module, a web page or a file in a project to:

- write outside its copy of the project, or get past the sandbox without your yes
- approve something that you did not allow, or change a limit or what Praxis approves for you
- read keys, sign-ins or files that it was not given
- reach the page of Praxis from another website or program
- change your branch without your yes or outside the rules of **Approve good results too**
- push or publish without your yes

## Limits that we know

- The sandbox stops commands from writing outside the copy. Commands cannot read your home folder, other disks or the folder of Praxis, except the agent's copy, the project's packages and git data, and the folders of languages and their tools. Commands of Codex can read more: only the places that keep sign-ins, browser data and command history are closed to them. Files outside these places, such as those of the system, can be read.
- Agents that only review get no files whose names say that they can hold a secret. Agents that build get every file that you committed, also such a file. A secret in a file with another name is not found.
- Version 0.8.0-preview.25 and earlier had serious faults: on a Mac, a command of an agent could find a way to approve its own requests, and commands could read files with sign-ins. Use a later version.
- An agent can be misled by text in a project or on a web page. For this reason, you approve the plan, the result and each step that is hard to undo, unless you let Praxis approve some of them.
- **Approve good results too** checks facts, such as passing tests and which files changed. It cannot tell whether a change is right or well meant. Use it where a mistake is easy to take back, and read the commits.
- Screen control finds serious steps by the English names of buttons, so it can miss one. It is off until you turn it on.
