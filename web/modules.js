// The page of modules: what is on, what is ready to add, and what each one may use.

const FILES = {
  none: 'Cannot see your files',
  read: 'Reads the copy of the project that an agent works in',
  write: 'Reads and changes the copy of the project that an agent works in',
};
const RANK = { none: 0, read: 1, write: 2 };

export function modulesPage({ h, part, send, draw, plural, makeModule, view }) {
  let data = null;
  let card = null; // the module that the person looks at now
  let typing = false;
  let open = false;
  let busy = false;
  let page = null; // the page of a module that is open now

  const act = async (change) => {
    busy = true; draw();
    try {
      const answer = await send('modules', change);
      if (change.do === 'make') card = null;
      if (answer.page) page = answer.page;
      else if (answer.card) card = answer.card;
      else if (answer.list) { data = answer; card = null; } else typing = Boolean(answer.type);
    } catch { return false; /* the banner says why */ } finally { busy = false; draw(); }
    return true;
  };
  const adds = (item) => `Adds ${[
    item.adds.tools.length > 0 && `${plural(item.adds.tools.length, 'tool')} for agents`,
    item.adds.check && 'a check of each result',
    item.adds.reviews.length > 0 && `${plural(item.adds.reviews.length, 'angle')} for a swarm review`,
    item.adds.view && `a page: ${item.adds.view.title}`,
  ].filter(Boolean).join(', ')}.`;
  const may = (item) => h('small', { className: item.uses.files === 'write' ? 'warn' : '' }, item.program ? `${FILES[item.uses.files]}.` : 'Runs no program.');
  const heading = (item) => h('h3', {}, item.name, h('small', {}, item.version));

  function lookCard() {
    const more = card.replaces && RANK[card.uses.files] > RANK[card.replaces.uses.files];
    const row = (name, ...text) => [h('dt', {}, name), h('dd', {}, text)];
    return h('section', { className: 'box asks' },
      heading(card), h('p', {}, card.description),
      h('dl', {},
        card.tools?.length > 0 && row('Agents can', h('ul', {}, card.tools.map((tool) => h('li', {}, h('b', {}, tool.name), ` ${tool.description}`)))),
        card.adds.check && row('Each result', 'It checks the changed files before you decide. It cannot stop a result.'),
        card.adds.reviews.length > 0 && row('In a swarm review', `New angle: ${card.adds.reviews.map((item) => item.title).join(', ')}`),
        card.adds.view && row('Adds a page', `${card.adds.view.title}. You open it here. It gets nothing from Praxis, and web requests are blocked. A page made to do harm could still send out a file that you open in it, so use only files that you would give to its author.`),
        row('It may use', card.program ? `${FILES[card.uses.files]}.` : 'Nothing. It runs no program.'),
        card.program && row('It never gets', 'The network, your home folder, keys, other projects, or your approvals and limits.'),
        row('From', [card.author ?? 'Author not given', card.license ?? 'licence not given', plural(card.files, 'file')].join(', '), h('small', {}, card.folder))),
      card.replaces && h('p', { className: more ? 'warn' : 'muted' }, more ? `It asks for more than version ${card.replaces.version}, which you have now.` : `It replaces version ${card.replaces.version}. You can go back.`),
      card.problem && h('p', { className: 'bad' }, `It cannot be turned on: ${card.problem}.`),
      h('p', { className: 'row' },
        !card.problem && !card.same && h('button', { className: 'main', disabled: busy, onclick: () => act({ do: 'add', folder: card.folder, mark: card.mark }) }, card.replaces ? 'Use this version' : 'Turn it on'),
        h('button', { className: 'quiet', onclick: () => { card = null; draw(); } }, card.same ? 'Close' : 'Not now')));
  }

  const lookNow = () => document.documentElement.dataset.look ?? 'light';
  const frame = h('iframe', { title: 'Page of a module' });
  frame.setAttribute('sandbox', 'allow-scripts'); // before the address, so that it holds from the start
  const name = h('strong', {});
  const viewer = h('div', { className: 'viewer', hidden: true }, h('p', { className: 'row' }, h('button', { className: 'quiet', onclick: () => { page = null; draw(); } }, 'Back to modules'), name), frame);
  const rest = h('div', { className: 'rest' });

  function draw_(root, show) {
    root.hidden = !show;
    if (!viewer.isConnected) root.append(rest, viewer);
    if (!show) page = null;
    const address = page ? `${page.address}#look=${lookNow()}` : 'about:blank';
    if (frame.getAttribute('src') !== address) frame.setAttribute('src', address);
    if (page) { name.textContent = page.title === page.from ? page.title : `${page.title}, from ${page.from}`; frame.title = page.title; }
    viewer.hidden = !page; rest.hidden = Boolean(page);
    root.classList.toggle('viewing', Boolean(page));
    if (show && !open) { open = true; card = null; act({ do: 'list' }); }
    open = show;
    if (!show) return;
    const working = view().jobs.length > 0;
    part(rest, [data, card, typing, busy, working], () => {
      if (!data) return h('p', { className: 'muted' }, 'Looking for modules…');
      const path = h('input', { placeholder: 'Folder of the module', 'aria-label': 'Folder of the module' });
      const off = busy || working;
      return [
        h('p', { className: 'lede' }, 'Modules add tools, checks, kinds of review and pages. Each one is separate from Praxis and gets only what you see here.'),
        working && h('p', { className: 'warn' }, 'You can change modules when no job runs.'),
        card && lookCard(),
        ...[['Yours', data.list.filter((item) => !item.builtIn)], ['Parts of Praxis', data.list.filter((item) => item.builtIn)]].map(([title, list]) => h('section', { className: 'box' }, h('h2', {}, title),
          list.length ? h('ul', {}, list.map((item) => h('li', {},
            h('div', {}, heading(item), item.problem ? h('p', { className: 'bad' }, item.problem) : [h('p', {}, item.description), h('small', {}, adds(item)), may(item)]),
            !item.problem && item.on && item.adds.view && h('button', { disabled: busy, onclick: () => act({ do: 'open', id: item.id }) }, 'Open'),
            !item.problem && h('button', { role: 'switch', 'aria-checked': String(item.on), 'aria-label': `${item.name}`, className: 'toggle', disabled: off, onclick: () => act({ do: item.on ? 'off' : 'on', id: item.id }) }, item.on ? 'On' : 'Off'),
            item.back && h('button', { className: 'quiet', disabled: off, onclick: () => act({ do: 'back', id: item.id }) }, `Back to ${item.back}`),
            !item.builtIn && h('button', { className: 'quiet danger', disabled: off, onclick: () => act({ do: 'remove', id: item.id }) }, 'Remove')))) : h('p', { className: 'muted' }, 'None yet.'))),
        data.offered.length > 0 && h('section', { className: 'box' }, h('h2', {}, 'Ready to add'), h('ul', {}, data.offered.map((item) => h('li', {},
          h('div', {}, item.problem ? [h('h3', {}, item.name), h('p', { className: 'bad' }, item.problem)] : [heading(item), h('p', {}, item.description)]),
          !item.problem && h('button', { disabled: off, onclick: () => act({ do: 'look', folder: item.folder }) }, item.update ? 'See the new version' : 'See what it does'))))),
        h('section', { className: 'box' }, h('h2', {}, 'Add another'),
          h('p', { className: 'muted' }, 'Let your agents make one. They work in a separate project with a guide and an example. You turn the result on here.'),
          h('p', { className: 'row' },
            h('button', { className: 'main', disabled: off, onclick: () => act({ do: 'make' }).then((opened) => opened && makeModule()) }, 'Make a module'),
            h('button', { disabled: off, onclick: () => act({ do: 'pick' }) }, 'Choose a folder')),
          typing && h('form', { className: 'row', onsubmit: (event) => { event.preventDefault(); act({ do: 'look', folder: path.value }); } }, path, h('button', {}, 'Look at it'))),
      ];
    });
  }
  return { draw: draw_ };
}
