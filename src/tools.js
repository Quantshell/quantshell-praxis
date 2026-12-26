// The tools that every agent gets from us. Reading, searching, editing,
// commands, background jobs, web search and so on come from Claude and Codex.

import { oneLine, plain } from './text.js';

const text = (description) => ({ type: 'string', description });
const list = (description) => ({ type: 'array', items: { type: 'string' }, description });

export const TOOLS = {
  todo_list: { description: 'Read the shared to-do list of this job.' },
  todo_update: {
    description: 'Add a step to the shared to-do list, or change one. Leave out id to add a step.',
    input: { id: { type: 'integer' }, text: text('The step, in a few words'), status: { type: 'string', enum: ['open', 'working', 'done'] } },
  },
  send_message: {
    description: 'Send a short message to another agent on this job, for example to agree on a function name. Use the agent\'s name, "lead", or "all".',
    input: { to: text('Who gets the message'), message: text('The message') },
    required: ['to', 'message'],
  },
  check_messages: { description: 'Read new messages to you from other agents and from the person.' },
  ask_person: {
    description: 'Ask the person one question and wait for the answer. Use it only for a choice that changes the result and that you cannot settle from the project.',
    input: { question: text('The question'), options: list('Two to four possible answers, if there are clear ones') },
    required: ['question'],
  },
  remember: {
    description: 'Suggest one lasting fact about this project for later jobs, such as how to run its tests or a decision that was made. The person decides if it is kept. Never suggest secrets, or what the code already shows.',
    input: { fact: text('The fact, in one sentence') },
    required: ['fact'],
  },
  look_at: {
    looks: true,
    roles: ['work', 'review'],
    description: 'See a drawing, a page or a picture as the person will see it. Use it after you draw something in code, then correct what is wrong and look again. The page runs, but it can load only files of this project, and not the internet.',
    input: {
      file: text('A file in your copy: svg, png, jpg, gif, webp, html, mp4 or webm'),
      content: text('Or the text of an SVG drawing or an HTML page, when it need not be a file'),
      width: { type: 'integer', description: 'Width of the window. 1280 if you leave it out' }, height: { type: 'integer', description: 'Height of the window. 800 if you leave it out' },
    },
  },
  show_person: {
    roles: ['work', 'review'],
    description: 'Put a picture, a page or a recording beside the result, so that the person can look at it. Use it for what is not a file of the project, such as options to choose from. Changed pictures and pages in the project are shown without this. Give options for one choice the same group.',
    input: {
      file: text('A file in your copy: svg, png, jpg, gif, webp, html, mp4 or webm'),
      content: text('Or the text of an SVG drawing or an HTML page, when it need not be a file'),
      caption: text('What it is, in two to six words'), group: text('What the person can choose, for example: Logo. Leave it out if there is no choice.'),
    },
    required: ['caption'],
  },
  run_tests: { description: "Run this project's tests in your copy, without network access." },
  run_command: {
    programs: ['grok', 'mistral', 'nvidia'],
    roles: ['work', 'review'],
    description: 'Run a shell command in your copy. Use this and not another shell tool. It runs in a sandbox: it can write only in your copy, and it has no network. If a command needs more, give a reason in outside, and the person is asked first. A command ends after ten minutes.',
    input: { command: text('The shell command'), outside: text('Why this command must run outside the sandbox. Leave it out for most commands.') },
    required: ['command'],
  },
  submit_plan: {
    roles: ['plan'],
    description: 'Give the person your plan. Call this once, when you know how to split the job.',
    input: {
      summary: text('What will be built and how, in two or three sentences'),
      tasks: {
        type: 'array', minItems: 1, maxItems: 8,
        items: {
          type: 'object',
          properties: {
            title: text('The task, in three to six words'),
            detail: text('Everything the worker needs: what to build, names to use, how to check it'),
            files: list('Files that the task will probably change'),
            after: { type: 'array', items: { type: 'integer' }, description: 'Numbers of the tasks, counted from 1, that must be finished first' },
          },
          required: ['title', 'detail'],
        },
      },
    },
    required: ['summary', 'tasks'],
  },
  finish_task: {
    roles: ['work'],
    description: 'Say that your task is finished. Your changes are then committed for you.',
    input: { summary: text('What you changed, in one to three sentences'), concerns: text('Anything the person must know. Leave it out if there is nothing.') },
    required: ['summary'],
  },
  submit_review: {
    roles: ['review'],
    description: 'Finish your review of the combined result.',
    input: { summary: text('What the job now does, for the person, in two to four sentences'), concerns: list('Problems that remain, or an empty list') },
    required: ['summary', 'concerns'],
  },
  submit_goal: {
    roles: ['goal'],
    description: "Say if the person's goal is reached. Call this once, at the end.",
    input: { met: { type: 'boolean', description: 'True only when you saw that every part of the goal is reached' }, why: text('What you saw that shows it, or exactly what is missing. Name files and lines') },
    required: ['met', 'why'],
  },
  submit_findings: {
    roles: ['look'],
    description: 'Give your findings. Call this once, at the end. An empty list is a good answer when you found nothing real.',
    input: {
      verdict: { type: 'string', enum: ['ready', 'needs work', 'unsure'], description: 'From your angle only' },
      summary: text('What you think from your angle, in one or two sentences'),
      findings: {
        type: 'array', maxItems: 6,
        items: {
          type: 'object',
          properties: {
            title: text('The problem or idea, in one short sentence'), detail: text('Why it matters, what shows it, and what to do'),
            where: text('File and line, section or part of the picture'), quote: text('Only in research: the exact words of the page that show it, copied without a change'), level: { type: 'string', enum: ['low', 'medium', 'high'] },
          },
          required: ['title', 'detail', 'level'],
        },
      },
    },
    required: ['verdict', 'summary', 'findings'],
  },
  submit_check: {
    roles: ['check'],
    description: 'Say whether the finding is true. Call this once, at the end.',
    input: {
      verdict: { type: 'string', enum: ['holds', 'does not hold', 'cannot tell'], description: 'holds: you saw it yourself. does not hold: you saw why it is wrong. cannot tell: what you can read does not settle it.' },
      reason: text('What you saw, and where, in one to three sentences'),
    },
    required: ['verdict', 'reason'],
  },
  submit_merge: {
    roles: ['merge'],
    description: 'Give the report. Every finding number goes in exactly one entry of findings.',
    input: {
      summary: text('What the person must know first, in two to four sentences'),
      findings: {
        type: 'array',
        items: { type: 'object', properties: { title: text('One short sentence'), detail: text('What it is, why it matters and what to do'), where: text('Where it is'), from: list('Numbers of the findings that say this, such as 3.2') }, required: ['title', 'detail', 'from'] },
      },
      splits: {
        type: 'array', description: 'Questions on which the agents disagree. Leave it empty if they do not.',
        items: { type: 'object', properties: { question: text('What they disagree about'), sides: { type: 'array', items: { type: 'object', properties: { view: text('What this side says'), from: list('Numbers of the findings on this side') }, required: ['view', 'from'] } } }, required: ['question', 'sides'] },
      },
    },
    required: ['summary', 'findings'],
  },
  start_server: {
    browser: true,
    roles: ['work', 'review'],
    description: 'Start this project\'s own web server, so that you can open it with the browser tools. A server that you start with your own command runs in the sandbox, and the browser cannot reach it. The person is asked first. Use the PORT variable, for example: npm run dev -- --port $PORT. The server stops when you finish.',
    input: { command: text('The shell command') },
    required: ['command'],
  },
  approve: {
    programs: ['claude', 'practice'],
    description: 'Used by the permission system. Do not call it yourself.',
    input: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } },
    required: ['tool_name', 'input'],
  },
};

const ALONE = ['look', 'merge', 'check']; // a swarm's agents have no team tools
export const READS = ['plan', 'goal', ...ALONE]; // these roles never change files

const READ_ONLY = new Set(['todo_list', 'check_messages']);

export function toolsFor(role, program, browser = false, looks = false) {
  return Object.entries(TOOLS)
    .filter(([, tool]) => (!tool.roles || tool.roles.includes(role)) && (!tool.programs || tool.programs.includes(program)) && (!tool.browser || browser) && (!tool.looks || looks))
    .filter(([name, tool]) => !ALONE.includes(role) || tool.roles?.includes(role) || name === 'approve')
    .filter(([name]) => !(role === 'plan' && name === 'run_tests'))
    .map(([name, tool]) => ({
      name,
      description: tool.description,
      inputSchema: { type: 'object', properties: tool.input ?? {}, required: tool.required ?? [] },
      annotations: { readOnlyHint: READ_ONLY.has(name) },
    }));
}

export function checkPlan(args) {
  const tasks = args.tasks;
  if (!Array.isArray(tasks) || tasks.length < 1 || tasks.length > 8) throw new Error('A plan needs one to eight tasks.');
  const planned = tasks.map((task, index) => {
    if (!task?.title || !task.detail) throw new Error(`Task ${index + 1} needs a title and a detail.`);
    const after = [...new Set((task.after ?? []).map(Number))];
    if (after.some((n) => !Number.isInteger(n) || n < 1 || n > index)) {
      throw new Error(`Task ${index + 1} can only wait for tasks that come before it in the list.`);
    }
    return { id: index + 1, title: oneLine(task.title, 80), detail: plain(task.detail), files: (task.files ?? []).map((file) => oneLine(file, 200)), after };
  });
  return { summary: plain(args.summary), tasks: planned };
}

/** What to show the person for one permission request from Claude. */
export function describeRequest(name, input = {}) {
  if (name === 'Bash') return { title: 'Run a command', detail: plain(input.command), reason: plain(input.description) };
  if (name === 'WebSearch') return { title: 'Search the web', detail: plain(input.query) };
  if (name === 'WebFetch') return { title: 'Open a web page', detail: plain(input.url), reason: plain(input.prompt) };
  if (name === 'SandboxNetworkAccess') return { title: 'Let a command use the network', detail: plain(input.host) };
  if (input.file_path) return { title: `${name} a file`, detail: plain(input.file_path) };
  return { title: `Use ${oneLine(name, 80)}`, detail: plain(JSON.stringify(input, null, 2)) };
}
