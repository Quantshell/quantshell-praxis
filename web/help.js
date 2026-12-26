// Help: a report of a problem, this version and the next one, and answers to the first questions.
// The report leaves this computer only when the person sends it.

const ANSWERS = (name, asApp) => [
  ['An AI service is not found', `Install it in a terminal and sign in there. Then choose Check now on the start page. If you installed it while ${name} was open and it is still not found, close ${name} and open it again.`],
  ['An agent waits and nothing happens', 'Look for the mark with "!". An agent that needs a decision waits for you, also when you look at another job or page.'],
  ['A job stopped in the middle', 'Open the job at the left and choose Continue this job. What the agents had saved is still there.'],
  ['I want to stop everything', 'Choose Stop all, or press Command or Ctrl with the full stop key. Your project stays as it was before the job.'],
  asApp ? [`Close ${name}`, `Choose Quit at the bottom of the list at the left. All agents stop. It also ends by itself, about two minutes after you close its page, when no job runs and none is scheduled.`] : ['The Terminal window', `${name} runs in the Terminal window that opened with it. When you close that window, ${name} and its agents stop.`],
];

export function helpPage({ h, call, send, banner, part, view, name, draw, pageErrors, closed }) {
  let text = null; // the report, as the person has changed it
  let making = false;

  const make = async () => {
    making = true; draw();
    try {
      ({ text } = await send('report', { browser: navigator.userAgent, size: `${innerWidth} x ${innerHeight}`, view: document.documentElement.dataset.look ?? 'light', errors: pageErrors }));
    } catch { /* the banner says why */ } finally { making = false; draw(); }
  };
  const save = () => {
    const link = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: `praxis-report-${new Date().toISOString().slice(0, 10)}.txt` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  const change = (way, version) => call('version', { do: way }).then(() => closed(`Version ${version} is in place, and ${name} is closed. Open it again in the way that you always do. You can close this tab.`)).catch((error) => banner(error.message, true));

  function drawPage(root, show) {
    root.hidden = !show;
    if (!show) return;
    const { version, jobs } = view();
    const busy = jobs.length > 0;
    part(root, [version, busy, making, text === null], () => [
      h('section', { className: 'box' }, h('h2', {}, 'Report a problem'),
        h('p', {}, `${name} writes a report that you can read and change. It sends nothing. You save the report and send it yourself.`),
        h('p', { className: 'muted' }, 'It has the version, your system, the state of your AI services, and what went wrong. It leaves out your code, your jobs, what agents wrote, names of projects and files, addresses and keys.'),
        text === null
          ? h('p', { className: 'row' }, h('button', { className: 'main', disabled: making, onclick: make }, making ? 'Making the report' : 'Make a report'))
          : [h('textarea', { className: 'report-text', rows: 18, value: text, spellcheck: false, 'aria-label': 'The report', oninput: (event) => { text = event.target.value; } }),
            h('p', { className: 'row' }, h('button', { className: 'main', onclick: save }, 'Save as a file'),
              h('button', { onclick: async (event) => { const button = event.target; await navigator.clipboard.writeText(text); button.textContent = 'Copied'; setTimeout(() => { button.textContent = 'Copy'; }, 1500); } }, 'Copy'),
              h('button', { className: 'quiet', onclick: () => { text = null; draw(); } }, 'Close')),
            h('p', { className: 'muted' }, 'Exactly this text is saved. Read it once before you send it.')]),
      h('section', { className: 'box' }, h('h2', {}, version.newer?.here ? `Version ${version.newer.version} is ready` : 'Versions'),
        h('p', {}, `You have version ${version.now}.`),
        version.newer?.here
          ? [version.newer.notes.length > 0 && h('ul', {}, version.newer.notes.map((line) => h('li', {}, line))),
            h('p', { className: 'row' }, h('button', { className: 'main', disabled: busy, onclick: () => change('install', version.newer.version) }, `Update to version ${version.newer.version}`)),
            h('p', { className: 'muted' }, busy ? 'You can update when no job runs.' : `${name} then closes, and you open it again. Your jobs, settings and keys stay, and you can go back.`)]
          : h('p', { className: 'muted' }, version.newer ? `Version ${version.newer.version} exists, but its file is not on this computer yet.` : `${name} does not look for newer versions by itself. When you have a newer copy, open its start file. It finds your jobs, settings and keys, and this version closes when no job runs.`),
        version.earlier && h('p', { className: 'row' }, h('button', { disabled: busy, onclick: () => change('back', version.earlier) }, `Go back to version ${version.earlier}`))),
      h('section', { className: 'box' }, h('h2', {}, 'If something does not work'), ANSWERS(name, view().asApp).map(([question, answer]) => h('details', {}, h('summary', {}, question), h('p', {}, answer)))),
    ]);
  }
  return { draw: drawPage, make };
}
