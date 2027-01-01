// The pages of a swarm: what many small agents must review, and the report that comes out.

import { CHECKED, CROWD, FIRST_ANGLES, MOST_AGENTS, MOST_CHECKS, TOKENS_EACH } from './angles.js';

const SUBJECTS = [['change', 'My uncommitted changes'], ['commit', 'The last commit'], ['branch', 'This branch, against the main branch'], ['file', 'A file in the project'], ['upload', 'A file or picture from my computer'], ['text', 'Text that I paste'], ['project', 'The whole project']];
const SETS = [['code', 'Code'], ['document', 'Document'], ['design', 'Design']];
const STRENGTH = { high: 'Main point', medium: 'Also said', low: 'Detail' }; // in research
const LEVEL = { high: 'Important', medium: 'Worth a look', low: 'Small' };
const number = (n) => n.toLocaleString('en');

export function swarmPage({ h, rich, part, call, send, banner, plural, face, shown, left, when, giveJob, openJob, view, time, begun }) {
  const pick = { subject: 'change', file: '', text: '', upload: null, question: '', set: 'code', chosen: [], own: [], each: 1, parts: 1, atOnce: 4, limit: null, cost: null, services: null, models: { small: {}, strong: {} }, check: true };
  const own = () => pick.own.map(([title]) => title);
  const added = (set) => (view()?.modules?.reviews ?? []).filter((item) => item.for === set).map((item) => [item.title, item.ask, item.from]);
  const all = () => [...added(pick.set), ...pick.own];
  const first = (set) => added(set).slice(0, FIRST_ANGLES).map(([title]) => title);
  let owner = null;

  const angles = () => all().filter(([title]) => pick.chosen.includes(title)).map(([title, ask]) => ({ title, ask }));
  const SPLITS = ['change', 'commit', 'branch', 'project']; // what can be looked at in parts
  let moreOpen = false; // the person opened "More options"
  let suits = null; // how many parts suit the project
  const parts = () => (SPLITS.includes(pick.subject) ? pick.parts : 1);
  const agents = () => angles().length * pick.each * parts();
  const limit = () => pick.limit ?? Math.max(20_000, agents() * TOKENS_EACH);

  const nameOf = (item, id) => item.models.find((one) => one.id === id)?.name ?? id;
  function modelOf(item, kind, label, usual, set) {
    const now = pick.models[kind][item.id] ?? '';
    const put = (event) => set({ models: { ...pick.models, [kind]: { ...pick.models[kind], [item.id]: event.target.value.trim() } } });
    return h('label', {}, label, item.models.length
      ? h('select', { onchange: put }, h('option', { value: '', selected: !now }, usual), ...item.models.map((one) => h('option', { value: one.id, selected: one.id === now }, one.name)))
      : h('input', { placeholder: usual, value: now, maxLength: 100, autocomplete: 'off', spellcheck: false, onchange: put }));
  }

  function drawForm(root, draw) {
    const { practice, project, cells, uncommitted } = view();
    const options = practice ? [] : view().services.filter((item) => item.version && item.chosen && item.signedIn !== false);
    if (owner !== project) {
      owner = project;
      Object.assign(pick, { subject: practice || !uncommitted ? 'project' : 'change', file: '', services: null, chosen: [...first(pick.set), ...own()] });
      if (practice) Object.assign(pick, { set: 'code', own: [], chosen: first('code'), each: 1, parts: 1, limit: null }); // the script knows only this
      suits = null;
      if (!practice) call('parts', {}).then((answer) => { suits = answer; draw(); }).catch(() => {});
    }
    if (wanted) { pick.subject = wanted; wanted = null; }
    // The modules changed, so none of the chosen angles is there now.
    if (pick.chosen.length && !angles().length) pick.chosen = first(pick.set);
    // A service can become ready after the page opened, so none chosen means the main one.
    if (!options.some((item) => pick.services?.includes(item.id))) pick.services = options.filter((item) => item.id === view().settings.lead).map((item) => item.id);
    pick.cost ??= view().settings.costLimit;
    const set = (change) => { Object.assign(pick, change); draw(); };
    // Typing must not draw the form again, so the fields that are typed in are not part of its key.
    part(root, [practice, project, uncommitted, pick.subject, pick.upload?.file, pick.set, pick.chosen, pick.own, pick.each, pick.parts, pick.atOnce, suits, pick.services, pick.models, pick.check, options.map((item) => [item.id, item.allowance, item.small, item.models]), cells?.cells.length, view().agent.name, view().modules], () => {
      const count = agents();
      const mine = h('input', { placeholder: 'Add your own angle', 'aria-label': 'Add your own angle', maxLength: 60, onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } } });
      const add = () => {
        const title = mine.value.trim();
        if (title && !all().some(([name]) => name === title)) set({ own: [...pick.own, [title, '']], chosen: [...pick.chosen, title] });
      };
      // What the button starts, in one line. The limits are typed below, so this line follows them.
      const sum = h('p', { className: 'sum' });
      const tell = () => { sum.textContent = count > MOST_AGENTS ? `${count} agents are too many` : count ? `${plural(count, 'agent')}${pick.check ? ', and a second look at each important finding' : ''}.${practice ? '' : ` They use ${number(limit())} tokens at most${pick.cost ? `, and $${pick.cost} where the service reports a cost` : ''}.`}` : 'Choose at least one angle.'; };
      tell();
      const show = (event) => { event.target.closest('details').open = true; }; // the browser can only point at a field that is visible
      const pills = (list) => list.map(([title, ask, from]) => h('button', { type: 'button', className: 'pill', title: from ? `${ask} (from the module ${from})` : ask, disabled: practice, 'aria-pressed': String(pick.chosen.includes(title)), onclick: () => set({ chosen: pick.chosen.includes(title) ? pick.chosen.filter((item) => item !== title) : [...pick.chosen, title] }) }, title));
      // The angles of each added module stand together, because there can be many.
      const groups = [...new Set(all().filter(([, , from]) => from && from !== 'Review angles').map(([, , from]) => from))];
      return h('form', { className: 'swarm', onsubmit: (event) => { event.preventDefault(); start(); } },
        h('section', { className: 'card' },
          h('label', {}, h('h2', {}, 'What to review'), h('select', { onchange: (event) => set({ subject: event.target.value }) }, SUBJECTS.filter(([id]) => !practice || id === 'project').map(([id, name]) => h('option', { value: id, selected: id === pick.subject }, name)))),
          pick.subject === 'change' && !uncommitted && h('p', { className: 'warn' }, 'There are no changes to review now.'),
          pick.subject === 'file' && [h('input', { value: pick.file, placeholder: 'src/index.js', 'aria-label': 'File in the project', list: 'swarmfiles', autocomplete: 'off', spellcheck: false, required: true, oninput: (event) => { pick.file = event.target.value; } }), h('datalist', { id: 'swarmfiles' }, (cells?.cells ?? []).filter((cell) => !cell.name.endsWith('/')).map((cell) => h('option', { value: cell.name })))],
          pick.subject === 'text' && h('textarea', { rows: 6, value: pick.text, 'aria-label': 'Text to review', required: true, oninput: (event) => { pick.text = event.target.value; } }),
          pick.subject === 'upload' && h('label', { className: 'upload' }, h('input', { type: 'file', 'aria-label': 'File from my computer', onchange: (event) => read(event.target.files[0], set) }), pick.upload && h('small', {}, pick.upload.file)),
          !practice && h('label', {}, 'What do you want to know?', h('textarea', { rows: 2, value: pick.question, placeholder: 'You can leave this empty. For example: is this safe to release?', oninput: (event) => { pick.question = event.target.value; } })),
          count > MOST_AGENTS && h('p', { className: 'warn' }, `The most is ${MOST_AGENTS}. Choose fewer angles or parts.`),
          count > CROWD && count <= MOST_AGENTS && h('p', {}, `This is a megaswarm. Agents work in teams, and each team has a leader. First ${8} agents run as a trial. Then you see what they used, and you decide whether the rest starts.`),
          options.filter((item) => item.caution && pick.services.includes(item.id)).map((item) => h('p', { className: 'warn' }, item.caution)),
          options.filter((item) => pick.services.includes(item.id)).map((item) => {
            const tight = item.allowance?.reduce((low, row) => (left(row) < left(low) ? row : low));
            return h('p', { className: 'muted' }, `${item.name}: ${tight ? `${left(tight)}% of your ${tight.name.toLowerCase()} allowance is left${tight.resetsAt ? `, until ${when(tight.resetsAt)}` : ''}.` : 'Allowance not reported.'}`);
          }),
          practice && h('p', { className: 'muted' }, 'This is practice. The agents follow a script and use no AI, so you cannot change what they review. In your own project you choose it.'),
          sum,
          h('p', { className: 'row' }, h('button', { className: 'main large', disabled: !count || count > MOST_AGENTS || (!practice && !pick.services.length) }, count > CROWD ? 'Start the trial' : 'Start the review'), practice && h('button', { type: 'button', className: 'large', onclick: () => send('crowd', {}).then(begun).catch(() => {}) }, 'Practise with 320 agents'), practice && h('button', { type: 'button', className: 'large', onclick: () => send('crowd', { kind: 'research' }).then(begun).catch(() => {}) }, 'Practise research with 96 agents'))),
        h('section', { className: 'card' },
          h('div', { className: 'row' }, h('h2', {}, 'Angles'), h('div', { className: 'switch', role: 'group', 'aria-label': 'Kind of review' }, SETS.filter(([id]) => !practice || id === 'code').map(([id, name]) => h('button', { type: 'button', 'aria-pressed': String(id === pick.set), onclick: () => set({ set: id, chosen: [...first(id), ...own()] }) }, name)))),
          h('p', { className: 'muted' }, 'Each agent looks from one angle, alone. It does not see the answers of the others.'),
          !all().length && h('p', { className: 'warn' }, 'No module that is on has angles for this kind of review. Turn one on under Modules, or write your own.'),
          h('div', { className: 'row angles' }, pills(all().filter(([title, , from]) => !groups.includes(from) && (!practice || pick.chosen.includes(title))))),
          !practice && groups.flatMap((from) => {
            const list = all().filter((item) => item[2] === from);
            const every = list.every(([title]) => pick.chosen.includes(title));
            return [h('div', { className: 'row' }, h('h3', {}, from), list.length > 1 && h('button', { type: 'button', className: 'quiet', onclick: () => set({ chosen: [...pick.chosen.filter((title) => !list.some(([name]) => name === title)), ...(every ? [] : list.map(([title]) => title))] }) }, every ? 'Choose none' : `Choose all ${list.length}`)), h('div', { className: 'row angles' }, pills(list))];
          }),
          !practice && h('div', { className: 'row' }, mine, h('button', { type: 'button', onclick: add }, 'Add')),
          !practice && h('label', { className: 'row' }, 'Agents for each angle', h('select', { onchange: (event) => set({ each: Number(event.target.value) }) }, [1, 2, 3].map((n) => h('option', { selected: n === pick.each }, String(n)))), h('small', {}, 'More agents show how sure a finding is.')),
          !practice && SPLITS.includes(pick.subject) && h('label', { className: 'row' }, 'Look at it in', h('select', { onchange: (event) => set({ parts: Number(event.target.value) }) }, [...new Set([1, 5, 10, 20, 40, 60, suits?.parts ?? 1])].sort((a, b) => a - b).map((n) => h('option', { value: n, selected: n === pick.parts }, n === 1 ? 'one piece' : `${n} parts${n === suits?.parts ? ', suits this project' : ''}`))), h('small', {}, 'With parts, each agent reads less and reads it better. Each part gets every angle.'))),
        h('details', { className: 'card', open: moreOpen, ontoggle: (event) => { moreOpen = event.target.open; } },
          h('summary', {}, 'More options'), h('div', { className: 'inner' },
          options.length > 1 && h('fieldset', {}, h('legend', {}, 'Small agents run on'), options.map((item) => h('label', { className: 'pick' }, h('input', { type: 'checkbox', checked: pick.services.includes(item.id), onchange: (event) => set({ services: options.map((one) => one.id).filter((id) => (id === item.id ? event.target.checked : pick.services.includes(id))) }) }), item.name))),
          options.filter((item) => pick.services.includes(item.id) || item.id === view().settings.lead).map((item) => h('div', { className: 'model' }, h('span', {}, item.name),
            pick.services.includes(item.id) && modelOf(item, 'small', 'Many agents', item.small ? `${nameOf(item, item.small)}, small` : 'Its usual model', set),
            modelOf(item, 'strong', count > CROWD ? 'Leaders, report and second looks' : 'Report and second looks', 'Its usual model', set))),
          h('label', { className: 'pick' }, h('input', { type: 'checkbox', checked: pick.check, onchange: (event) => set({ check: event.target.checked }) }), 'Give each important finding a second look'),
          h('small', {}, `One more agent opens the place and tries to show that the finding is wrong.${options.length > 1 ? ' It runs on another service if you chose more than one.' : ''} ${MOST_CHECKS} findings at most.`),
          h('div', { className: 'row limits' },
            h('label', {}, 'Most tokens together', h('input', { type: 'number', min: 20000, max: 100000000, step: 'any', value: limit(), oninvalid: show, oninput: (event) => { pick.limit = Number(event.target.value) || null; tell(); } })),
            !practice && h('label', {}, 'Highest cost in $, where it is reported', h('input', { type: 'number', min: 0.1, max: 1000, step: 'any', value: pick.cost, oninvalid: show, oninput: (event) => { pick.cost = Number(event.target.value) || null; tell(); } }))),
          !practice && count > 8 && h('label', { className: 'row' }, 'At the same time', h('select', { onchange: (event) => set({ atOnce: Number(event.target.value) }) }, [4, 8, 16, 32].map((n) => h('option', { selected: n === pick.atOnce }, String(n)))), h('small', {}, 'The others wait. If this computer cannot hold so many, or a service says it is too much, fewer run.')),
          !practice && h('p', { className: 'muted' }, `The agents stop at 80% of the limit, so that ${view().agent.name} can still put the findings together. An answer that is on its way can go a little over it. The services do not say what share of your allowance this is.`))));
    });
  }

  function read(file, set) {
    if (!file) return;
    if (file.size > 10_000_000) { banner('Choose a file under 10 MB.', true); return; }
    const reader = new FileReader();
    reader.onload = () => { banner(''); set({ upload: { file: file.name, data: reader.result.slice(reader.result.indexOf(',') + 1) } }); };
    reader.onerror = () => banner('The file could not be read.', true);
    reader.readAsDataURL(file);
  }

  function start() {
    const kind = pick.subject;
    send('swarm', { subject: { kind, ...(kind === 'file' ? { file: pick.file.trim() } : kind === 'text' ? { text: pick.text } : kind === 'upload' ? pick.upload : {}) }, question: pick.question, angles: angles(), each: pick.each, parts: parts(), atOnce: pick.atOnce, tokenLimit: limit(), costLimit: pick.cost, workers: view().practice ? undefined : pick.services, models: pick.models, check: pick.check }).then(begun).catch(() => {});
  }

  /** The trial is over: what it used, and what all of them will use. */
  function drawTrial(root, run, answer) {
    const ask = run.asks.find((item) => item.kind === 'trial');
    part(root, [ask, view().agent.name], () => {
      if (!ask) return null;
      const limit = h('input', { type: 'number', min: 20000, max: 100000000, step: 'any', value: run.swarm.tokenLimit });
      const over = ask.all && ask.all > run.swarm.tokenLimit * 0.8;
      return h('form', { className: 'ask', onsubmit: (event) => answer(ask, { start: true, tokenLimit: limit.value })(event) },
        h('div', { className: 'asker' }, face('lead', 'needs you', 52), h('div', {}, h('p', { className: 'muted' }, `The trial worked: ${plural(ask.done, 'agent')} finished`), h('h2', {}, `Start all ${ask.count} agents?`))),
        h('ul', { className: 'facts' }, h('li', {}, `${ask.count - ask.done} more agents`), h('li', {}, `${ask.teams} teams`), h('li', {}, `${ask.atOnce} at the same time`), h('li', {}, `about ${plural(ask.minutes, 'minute')}`)),
        ask.used ? h('p', {}, `The trial used ${number(ask.used)} tokens${ask.cost ? ` and $${ask.cost.toFixed(2)}` : ''}. If the rest is like it, all of them use about ${number(ask.all)}${ask.costAll ? ` and $${ask.costAll.toFixed(2)}` : ''}, and the leaders and second looks some more. This is an estimate.`) : h('p', { className: 'muted' }, run.practice ? 'Scripted agents use no tokens, so there is no estimate here. With real agents you see what the trial used and what the rest will use.' : 'The service did not report what the trial used, so there is no estimate.'),
        over && h('p', { className: 'warn' }, 'This does not fit under your limit. The agents that do not fit will not start.'),
        !run.practice && h('label', { className: 'row' }, 'Stop at', limit, 'tokens'),
        h('p', { className: 'row' }, h('button', { className: 'main' }, `Start all ${ask.count}`), h('button', { type: 'button', onclick: answer(ask, { start: false }) }, 'Only report on the trial')));
    });
  }

  const asJob = (item) => `${item.title}\n\n${item.detail}${item.where ? `\n\nPlace: ${item.where}` : ''}`;
  const names = (list) => list.map(shown).join(', ');

  function asText(run) {
    const { report, swarm } = run;
    if (report.sources) {
      return [`# ${run.job}`, run.practice && 'This is practice. The pages are made up, and no AI wrote this report.', report.summary, report.why, report.limited,
        ...report.findings.map((item) => `## ${item.title}\n${item.sources.map(({ number: n, quote }) => `- "${quote}" [${n}]`).join('\n')}${item.check ? `\n\nSecond look: ${CHECKED[item.check.verdict].toLowerCase()}. ${item.check.reason}` : ''}`),
        `## Sources\n${report.sources.map(({ title, address, date }, i) => `${i + 1}. ${[title, date, address].filter(Boolean).join(', ')}`).join('\n')}`].filter(Boolean).join('\n\n');
    }
    return [`# Review of ${swarm.subject.name}`, report.summary, report.why, report.limited, `${report.looked} agents finished: ${report.verdicts.ready} ready, ${report.verdicts.work} needs work, ${report.verdicts.unsure} unsure.`,
      ...report.findings.map((item) => `## ${item.title}\n${LEVEL[item.level]}. Said by ${item.by.length} of ${report.looked}: ${names(item.by)}.${item.check ? ` Second look: ${CHECKED[item.check.verdict].toLowerCase()}. ${item.check.reason}` : ''}${item.where ? ` Place: ${item.where}.` : ''}\n\n${item.detail}`),
      report.splits.length ? `## Where they do not agree\n${report.splits.map((split) => `**${split.question}**\n${split.sides.map((side) => `- ${side.view} (${names(side.by)})`).join('\n')}`).join('\n\n')}` : null].filter(Boolean).join('\n\n');
  }

  const pageLine = ({ title, address, date }) => [h('strong', {}, title), h('small', {}, [date, address].filter(Boolean).join(', '))];
  /** Research: the pages that say it, each with its own words. */
  const quotes = (item, sources) => h('details', { className: 'sources' }, h('summary', {}, plural(item.sources.length, 'source')),
    h('ul', {}, item.sources.map(({ number: n, quote }) => h('li', {}, h('q', {}, quote), h('p', {}, `${n}. `, ...pageLine(sources[n - 1]))))));

  // ---- From a finding to a fix ---

  const FIXABLE = ['change', 'commit', 'branch', 'file', 'project'];
  const chosen = new Map(); // review id -> { numbers, note }
  /** Already chosen: what is important or worth a look, unless the second look says that it does not hold. */
  function choiceOf(run) {
    if (!chosen.has(run.id)) chosen.set(run.id, { numbers: new Set(run.report.findings.flatMap((item, i) => (item.level !== 'low' && item.check?.verdict !== 'does not hold' && !stateOf(run, i) ? [i] : []))), note: '' });
    const choice = chosen.get(run.id);
    for (const number of choice.numbers) if (stateOf(run, number)) choice.numbers.delete(number);
    return choice;
  }
  /** The newest fix that says something about this finding. */
  function stateOf(run, number) {
    const fix = (run.fixes ?? []).find((item) => item.numbers.includes(number) && !['partly', 'discarded', 'stopped', 'failed'].includes(item.phase));
    return fix && { id: fix.id, words: fix.phase === 'accepted' ? 'Fixed' : fix.phase === 'kept' ? 'Its fix is on a branch' : 'Agents fix this now', done: fix.phase === 'accepted' };
  }
  function fixBar(run, redraw) {
    const choice = choiceOf(run);
    const { settings, services, practice, uncommitted } = view();
    const count = choice.numbers.size;
    const all = run.report.findings.map((_, i) => i).filter((i) => !stateOf(run, i));
    const every = all.length > 0 && all.every((i) => choice.numbers.has(i));
    const lead = services.find((item) => item.id === settings.lead)?.name;
    const go = () => send('fix', { review: run.id, numbers: [...choice.numbers], note: choice.note }).then(begun).catch(() => {});
    return [
      h('div', { className: count ? 'row fixbar stays' : 'row fixbar' }, h('button', { type: 'button', className: 'main large', disabled: !count || (!practice && !lead), onclick: go }, count ? `Fix ${plural(count, 'finding')}` : 'Choose what to fix'),
        all.length > 1 && h('button', { type: 'button', className: 'quiet', onclick: () => { choice.numbers = new Set(every ? [] : all); redraw(); } }, every ? 'Choose none' : 'Choose all')),
      !practice && h('label', {}, 'Is there anything that the agents must know?', h('input', { value: choice.note, maxLength: 2000, placeholder: 'You can leave this empty. For example: keep the names as they are.', autocomplete: 'off', oninput: (event) => { choice.note = event.target.value; } })),
      h('p', { className: 'muted' }, `Agents work in their own copies. You see the fix before it goes into your ${uncommitted && !practice ? 'files, next to the changes that you have not committed' : 'project'}.${practice || !lead ? '' : ` This uses your ${lead} account, for ${settings.minutesPerJob} minutes at most${settings.costLimit ? `, and stops at $${settings.costLimit} if the service reports a cost` : ''}.`}`)];
  }

  function drawReport(root, run) {
    const { report } = run;
    const fixes = Boolean(report) && run.phase === 'reviewed' && !report.sources && report.findings.length > 0 && FIXABLE.includes(run.swarm.subject.kind);
    const redraw = () => drawReport(root, run);
    const now = view();
    part(root, report ? [run.id, report, run.phase, now.practice, now.agent.name, run.fixes, fixes && [[...choiceOf(run).numbers], Boolean(now.uncommitted), now.settings.lead, now.settings.minutesPerJob, now.settings.costLimit]] : null, () => {
      if (!report) return null;
      const { verdicts } = report;
      return h('section', { className: 'ask past report' },
        h('div', { className: 'asker' }, face('lead', 'done', 52), h('div', {}, h('p', { className: 'muted' }, report.merged ? `${view().agent.name} put the findings together` : 'Separate findings'), h('h2', {}, report.findings.length ? plural(report.findings.length, 'finding') : 'No findings'))),
        report.summary && h('p', {}, rich(report.summary)),
        [report.why, report.limited, report.unchecked ? `${plural(report.unchecked, 'important finding')} did not get a second look.` : null].filter(Boolean).map((text) => h('p', { className: 'warn' }, text)),
        report.sources ? h('ul', { className: 'facts' }, h('li', {}, `${plural(report.sources.length, run.practice ? 'made-up page' : 'page')} read`), h('li', {}, `${plural(report.looked, 'agent')} finished`), h('li', { className: 'good' }, 'Each quote is in its page'), report.refused ? h('li', { className: 'warn' }, `${plural(report.refused, 'wrong quote')} refused`) : null)
          : h('ul', { className: 'facts' }, h('li', {}, `${plural(report.looked, 'agent')} finished`), h('li', { className: 'good' }, `${verdicts.ready} ready`), h('li', { className: 'warn' }, `${verdicts.work} needs work`), verdicts.unsure ? h('li', {}, `${verdicts.unsure} unsure`) : null),
        h('ol', { className: 'findings' }, report.findings.map((item, i) => h('li', { 'data-fixed': stateOf(run, i)?.done ? '' : null, 'data-level': !report.sources ? item.level : item.level === 'high' ? 'medium' : 'low' },
          h('div', { className: 'row' }, fixes && !stateOf(run, i)?.done ? h('label', { className: 'choose' }, h('input', { type: 'checkbox', checked: choiceOf(run).numbers.has(i), disabled: Boolean(stateOf(run, i)), onchange: (event) => { choiceOf(run).numbers[event.target.checked ? 'add' : 'delete'](i); redraw(); } }), h('h3', {}, rich(item.title))) : h('h3', {}, rich(item.title)), h('span', { className: 'level' }, (report.sources ? STRENGTH : LEVEL)[item.level])),
          h('p', {}, rich(item.detail)), item.where && !report.sources && h('p', {}, h('code', {}, item.where)),
          item.check && h('p', { className: 'second', 'data-verdict': item.check.verdict }, h('strong', {}, `Second look: ${CHECKED[item.check.verdict].toLowerCase()}`), ' ', ...rich(item.check.reason)),
          !item.check && item.level === 'high' && run.phase === 'checking' && h('p', { className: 'second' }, 'Waits for a second look'),
          item.sources ? quotes(item, report.sources) : h('details', {}, h('summary', {}, report.looked <= CROWD && h('span', { className: 'dots', 'aria-hidden': 'true' }, Array.from({ length: report.looked }, (_, i) => h('i', { className: i < item.by.length ? 'on' : '' }))), item.asked ? `${item.by.length} of the ${item.asked.of} agents that looked there said this${item.asked.parts > 1 ? `, in ${item.asked.parts} parts` : ''}` : `${item.by.length} of ${report.looked} agents said this`),
            h('ul', {}, item.said.map((one) => h('li', {}, h('strong', {}, shown(one.agent)), h('p', {}, rich(`${one.title}. ${one.detail}`)))))),
          fixes && stateOf(run, i) && h('p', { className: `fixed${stateOf(run, i).done ? ' good' : ''}` }, stateOf(run, i).words, h('button', { type: 'button', className: 'quiet', onclick: () => openJob(stateOf(run, i).id) }, 'See the fix')),
          !view().practice && h('p', { className: 'row' }, !fixes && h('button', { type: 'button', onclick: () => giveJob(asJob(item)) }, 'Make this a job'), h('button', { type: 'button', className: 'quiet', onclick: (event) => { const button = event.target; send('memory', { do: 'later', text: asJob(item) }).then(() => { button.disabled = true; button.textContent = 'Saved for later'; }).catch(() => {}); } }, 'Save for later'))))),
        ...(fixes && report.findings.some((_, i) => !stateOf(run, i)) ? fixBar(run, redraw) : []),
        report.splits.length ? h('section', { className: 'splits' }, h('h2', {}, 'Where they do not agree'), report.splits.map((split) => h('div', {}, h('h3', {}, rich(split.question)), h('ul', {}, split.sides.map((side) => h('li', {}, h('p', {}, rich(side.view)), h('small', {}, report.sources ? plural(side.by.length, 'page') : names(side.by)))))))) : null,
        report.sources && h('details', {}, h('summary', {}, `All ${plural(report.sources.length, 'page')}`), h('ol', { className: 'pages' }, report.sources.map((source) => h('li', {}, ...pageLine(source))))),
        h('p', { className: 'row' }, h('button', { type: 'button', onclick: async (event) => { const button = event.target; await navigator.clipboard.writeText(asText(run)); button.textContent = 'Copied'; setTimeout(() => { button.textContent = 'Copy the report'; }, 1500); } }, 'Copy the report')));
    });
  }

  function drawTitle(root, after, run, buttons) {
    const looks = run.rows?.filter((row) => row.kind === 'look') ?? run.agents.filter((agent) => agent.role === 'look');
    const done = looks.filter((agent) => ['done', 'stopped'].includes(agent.status)).length;
    const tokens = run.tokens ?? run.agents.reduce((sum, agent) => sum + agent.tokens, 0);
    const some = looks.some((agent) => agent.result || agent.verdict);
    const steps = ['looking', 'merging', 'checking', 'reviewed'];
    const now = steps.indexOf(run.phase === 'trial ready' ? 'looking' : run.phase);
    const total = run.swarm.seats?.length ?? run.swarm.angles.length * run.swarm.each;
    part(root, [run.job, run.phase, run.note, run.endedAt, done, tokens, run.swarm.trial, run.swarm.waitsUntil, view().agent.name], () => [
      h('h1', { className: 'job', title: run.job }, run.job.split('\n')[0]),
      h('div', { className: 'progress' }, h('ol', { className: 'steps' }, ['Look', 'Put together', 'Second look', 'Report'].map((name, i) => h('li', { className: run.phase === 'reviewed' || i < now ? 'past' : i === now && !run.endedAt ? 'now' : '' }, name))),
        h('span', {}, run.phase === 'trial ready' ? 'The trial is finished' : run.phase === 'looking' ? run.swarm.waitsUntil ? `The service needs a break until ${when(run.swarm.waitsUntil)}` : run.swarm.trial === 'next' ? `Trial: ${done} of ${8} agents finished` : `${done} of ${total} agents finished` : run.phase === 'merging' ? `${view().agent.name} puts the findings together` : run.phase === 'checking' ? 'Other agents check the important findings' : run.phase === 'reviewed' ? `Finished in ${time(run.activeMs)}` : run.phase === 'stopped' ? 'Stopped' : run.phase === 'failed' ? 'Failed' : 'Getting ready'),
        run.practice ? null : h('span', {}, `${number(tokens)} of at most ${number(run.swarm.tokenLimit)} tokens`))]);
    part(after, [run.phase, run.note, run.endedAt, some, view().agent.name], () => [
      run.note && run.note !== run.report?.why && h('p', { className: run.phase === 'failed' ? 'note bad' : 'note' }, run.note),
      run.phase === 'looking' && h('p', { className: 'row' }, h('button', { disabled: !some, onclick: () => send('wrap', { id: run.id }).catch(() => {}) }, 'Report now, with what is found')),
      run.rows && ['stopped', 'failed'].includes(run.phase) && Object.keys(run.copies).length ? h('p', { className: 'row' }, h('button', { className: 'main', onclick: () => send('resume', { id: run.id }).catch(() => {}) }, `Continue with the other ${plural(looks.filter((row) => row.status !== 'done').length, 'agent')}`)) : null,
      run.endedAt && buttons()]);
  }

  /** Fill the form from another page, for example with the branch of a pull request. */
  let wanted = null;
  const choose = (subject) => { wanted = subject; };

  return { choose, drawForm, drawReport, drawTitle, drawTrial };
}
