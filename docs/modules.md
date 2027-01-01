# Modules

A module adds something to Quantshell Praxis without changing it. It is a folder with a `module.json` and, if it needs one, a small program. You turn each module on yourself, after you see what it adds and what it may use.

This is version 1 of the format. `modules/loose-ends/` is a complete example.

## What a module can add

| In `adds` | What it is |
| --- | --- |
| `tools` | Tools that agents can use while they work. List every name. A tool that is not listed stays hidden. |
| `check` | One tool that looks at the combined result before the person decides. Its findings show in the review. It informs and never blocks. |
| `view` | A page of its own, with a `title` and a `file`, which the person opens under **Modules**. It needs no program. |
| `reviews` | Angles for a swarm review: `for` is `code`, `document` or `design`, with a `title` and what to `ask`. These need no program. |

A module can have 12 angles for each kind of review.

Some parts of Praxis are modules of this format too, in `modules/built-in/`. They are on at the start. To change one, make a module with the same `id`: when you turn it on, it takes the place of the built-in one, also while yours is off. **Remove** brings the built-in one back.

## What a module may use

| `uses.files` | What the program sees |
| --- | --- |
| `none` | Its own files only. This is what you get if you leave it out. |
| `read` | Also the copy of the project that the agent works in. |
| `write` | It can also change that copy. The person sees every change in the review. Agents that only plan do not get these tools, and a check never writes. |

The operating system holds a module to this. The wall refuses everything, and then allows only Node, the module's own files and the copy of the project. `test/modules.test.js` tries to get past it:

| It tries to | Linux | macOS |
| --- | --- | --- |
| use the internet or a server on this computer, Praxis included | refused | refused |
| read your home folder, other projects or the settings of Praxis | refused | refused |
| write to the module, `.git`, or a copy that it may only read | refused | refused |
| change the settings of Praxis, stop its process, or list `/Applications` and `/Users` | refused | not tested yet |
| see the names at the top of the disk, such as `Users` | refused | it can, but not what is in those folders. macOS starts no program without it |
| use the clipboard or the keychain | not on Linux | not shown; the rules refuse the programs and services for it |
| start another program | it starts behind the same wall | refused |

A module has no way to approve anything or to change a limit: those are in Praxis, which it cannot reach. If the wall does not work on a computer, modules with a program do not start there.

Network and screen use are not in version 1, and a module's program is always for Node.

## A page of its own

`"view": { "title": "Stress test", "file": "view.html" }` adds a page. `modules/stress-test/` is an example. The file is one `.html` name in the module's folder, at most 6 MB, with its scripts, styles, pictures and fonts inside it.

- The page runs in a closed frame and gets nothing from Praxis: no project, no job, no messages. To give it a file, the person picks one with a file button on the page.
- Every ordinary web request is blocked. `test/view.test.js` has it try a request, an outside picture, a new window, a form and going to another address, in a real browser.
- **One gap: WebRTC**, the way browsers connect to each other for calls. Praxis asks the browser to block it, but Chrome does not do that yet: in our test, packets got out. A page made to do harm could send out what you give it, but it still has nothing from Praxis. So give a page only files that you would give to its author.
- It is shown only while the module is on and its files are the ones that you turned on.
- Praxis adds `#look=light`, `#look=dark` or `#look=classic` to the address, and changes it when the person does.

## module.json

```json
{
  "praxis": 1,
  "id": "loose-ends",
  "name": "Loose ends",
  "version": "1.0.0",
  "description": "What it does, in one or two sentences.",
  "run": ["node", "main.js"],
  "uses": { "files": "read" },
  "adds": { "tools": ["find"], "check": "check" }
}
```

- `id`: 2 to 24 small letters, digits or hyphens.
- `run`: `node` and a file in the folder. Add a `package.json` with `{ "type": "module" }` if the files use `import`. Packages are not installed.
- `author` and `license` are optional. Any other word is an error, so that nothing is asked for unseen.
- A module has at most 300 files and 10 MB, and no links.

## The program

It speaks MCP over standard input and output, one JSON message on each line. The example's `serve.js` does this for you. Its working folder is the copy of the project, or an empty folder if it may not see files. It gets a minute for each call.

A tool returns text. A check is called with `files` (the changed files) and `base` (the commit where the job started), and returns:

```json
{ "ok": false, "summary": "2 found in 5 changed files.",
  "items": [{ "title": "Debugger stop", "where": "src/a.js:12", "level": "high" }] }
```

`level` is `high`, `medium` or `low`.

## From a folder to a module in use

1. Praxis reads `module.json` and starts the program once in an empty folder.
2. You see what it adds and may use, and turn it on.
3. Praxis keeps its own copy, with a mark made from every file. If a file changes later, the module does not start.
4. A new version is a new yes. The version before it is kept, and one press goes back.

Turning a module off, or a module that breaks, never stops Praxis from starting.
