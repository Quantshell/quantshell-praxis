// The repository page: changes, history, branches, and the exchange with GitHub.
// Everything that leaves this computer goes through a window that shows what will be sent.

import { drawDiff, splitDiff } from './diff.js';
import { NAME } from './name.js';

const KIND = { new: 'New', changed: 'Changed', deleted: 'Deleted', conflict: 'Conflict', choose: 'Deleted on one side', resolved: 'Resolved' };
const CHECKS = { pass: ['good', 'Checks pass'], fail: ['bad', 'Checks fail'], run: ['warn', 'Checks run'] };
const REVIEW = { APPROVED: ['good', 'Approved'], CHANGES_REQUESTED: ['warn', 'Changes requested'] };

export function repository({ $, h, part, call, banner, command, plural, giveJob, review, choose }) {
  let shown = false;
  let data = null;
  let busy = null; // what runs now
  let tab = 'changes';
  let project = null;
  let skipped = new Set(); // files that are not in the next commit
  let seen = new Set(); // files that were already in the list
  let picked = null; // the file or the commit on the right
  let detail = null; // its lines
  let lists = null; // pull requests and issues

  const ago = (at) => {
    const minutes = Math.round((Date.now() - at) / 60_000);
    if (minutes < 60) return minutes < 1 ? 'now' : `${minutes} min ago`;
    if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
    return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: minutes > 300 * 24 * 60 ? 'numeric' : undefined });
  };
  const link = (url, text) => h('a', { href: url, target: '_blank', rel: 'noreferrer' }, text);
  const web = () => `https://github.com/${data.remote.github}`;

  function take(next) {
    data = next;
    for (const item of data.files) if (!seen.has(item.file) && item.warning) skipped.add(item.file); // the person must choose these
    seen = new Set(data.files.map((item) => item.file));
    skipped = new Set([...skipped].filter((file) => seen.has(file)));
    if (tab === 'changes' && picked && !seen.has(picked)) picked = null;
    if (tab === 'changes' && !picked && data.files.length) pick(data.files[0].file);
    else if (tab === 'changes' && picked) loadDetail(); // it can have changed
    draw();
  }
  const load = () => call('repo').then((next) => { if (!busy) take(next); }).catch((error) => banner(error.message, true));

  /** Do one thing, and show the repository after it. */
  async function run(label, action, quiet) {
    if (busy) return null;
    busy = label;
    banner('');
    draw();
    try {
      const answer = await call('repo', action);
      busy = null;
      if (answer.repo) take(answer.repo);
      if (answer.note) banner(answer.note, 'good');
      if (answer.conflict) askConflict(action, answer.conflict);
      return answer;
    } catch (error) {
      busy = null;
      if (!quiet) banner(error.message, true);
      draw();
      return null;
    }
  }

  function pick(id) {
    if (id !== picked) detail = null;
    picked = id;
    draw();
    loadDetail();
  }
  function loadDetail() {
    const id = picked;
    call('repo', { do: 'diff', ...(tab === 'history' ? { id } : { file: id }) }).then((answer) => {
      if (picked !== id) return;
      const next = { id, files: splitDiff(answer.diff), counts: answer.files, at: detail?.id === id ? detail.at : 0 };
      detail = next;
      draw();
    }).catch(() => {}); // the file went away, and the next look shows that
  }

  // ---- Windows that ask first ------------------------------------------------------------

  /** A small window with one main button. "go" returns false to keep the window open. */
  function ask({ title, content, button, danger, go }) {
    const box = h('dialog', { className: 'window', 'aria-label': title });
    const problem = h('p', { className: 'bad', role: 'alert', hidden: true });
    const main = button && h('button', { className: danger ? 'main danger' : 'main' }, button);
    const form = h('form', { onsubmit: async (event) => {
      event.preventDefault();
      if (!go) return;
      main.disabled = true;
      problem.hidden = true;
      try { if (await go() !== false) box.close(); } catch (error) { problem.textContent = error.message; problem.hidden = false; }
      main.disabled = false;
    } }, h('h2', {}, title), ...[content].flat().filter(Boolean), problem, h('p', { className: 'row end' }, h('button', { type: 'button', onclick: () => box.close() }, button ? 'Cancel' : 'Close'), main));
    box.append(form);
    box.addEventListener('close', () => box.remove());
    document.body.append(box);
    box.showModal();
    return box;
  }
  /** Do something from a window. A problem stays in the window. */
  async function from(label, action) {
    busy = label;
    draw();
    try {
      const answer = await call('repo', action);
      busy = null;
      if (answer.repo) take(answer.repo);
      banner(answer.note ?? '', 'good');
      if (answer.conflict) askConflict(action, answer.conflict);
      return answer;
    } finally { busy = null; draw(); }
  }
  const field = (label, input, note) => h('label', { className: 'field' }, label, input, note && h('small', {}, note));
  const text = (props) => h('input', { autocomplete: 'off', spellcheck: false, ...props });
  const sending = (commits, count) => h('ul', { className: 'sending' }, commits.slice(0, 8).map((item) => h('li', {}, item.title)), count > 8 && h('li', { className: 'muted' }, `and ${count - Math.min(8, commits.length)} more`));

  function askPush() {
    const { sync, branch, remote, head } = data;
    ask({
      title: sync.upstream ? `Push ${plural(sync.count, 'commit')}?` : `Publish the branch ${branch}?`,
      content: [h('p', {}, 'This sends to ', h('strong', {}, remote.github ?? remote.url), `, branch ${branch}.`), sync.count ? sending(sync.unsent, sync.count) : h('p', { className: 'muted' }, 'It has no new commits.')],
      button: sync.upstream ? 'Push' : 'Publish', go: () => from('Pushing', { do: 'push', id: head }),
    });
  }
  function askPublish() {
    if (!data.github?.user) return askSignIn();
    const name = text({ value: project.split('/').at(-1).replace(/[^\w.-]+/g, '-'), required: true });
    const open = h('input', { type: 'checkbox' });
    return ask({
      title: 'Publish this project to GitHub?',
      content: [field('Name', name, `In your account, ${data.github.user}. For an organization, write OWNER/NAME.`), h('label', { className: 'check' }, open, 'Public. Everyone can see the code and its whole history.'),
        h('p', { className: 'muted' }, `This makes a new repository, private unless you choose public. It sends the branch ${data.branch} with all its commits. Changes that you have not committed stay here.`)],
      button: 'Publish', go: () => from('Publishing', { do: 'publish', name: name.value.trim(), isPublic: open.checked, id: data.head }),
    });
  }
  function askSignIn() {
    const missing = !data?.github?.installed;
    ask({
      title: 'Connect GitHub',
      content: [h('p', {}, `${NAME} uses GitHub's own program, gh, and never sees your password.`),
        h('ol', { className: 'howto' }, missing && h('li', {}, h('span', {}, 'Install it in a terminal, or from ', link('https://cli.github.com', 'cli.github.com')), command('brew install gh')), h('li', {}, 'Sign in', command('gh auth login --web'))),
        data?.github?.problem && h('p', { className: 'warn' }, data.github.problem)],
      button: 'I have done this', go: async () => {
        const answer = await from('Checking', { do: 'account' });
        if (!answer.repo.github?.user) throw new Error(answer.repo.github?.installed ? 'gh is there, but nobody is signed in.' : 'gh is still not there.');
      },
    });
  }
  function askConflict(action, { name, files }) {
    ask({
      title: 'Both sides changed the same lines',
      content: [h('p', {}, `Your branch and ${name} differ in:`), h('ul', { className: 'sending' }, files.slice(0, 8).map((file) => h('li', {}, h('code', {}, file)))), h('p', { className: 'muted' }, 'Nothing has changed yet. If you continue, git marks these lines in the files. You choose the right text in your editor, then commit here. You can cancel the merge until then.')],
      button: 'Merge, and let me resolve it', go: () => from('Merging', { ...action, leave: true }),
    });
  }
  function askBranch(start) {
    const name = text({ required: true, placeholder: 'add-tags' });
    ask({ title: 'New branch', content: [field('Name', name), h('p', { className: 'muted' }, `It starts from ${start}. Your uncommitted changes come with you.`)], button: 'Make the branch', go: () => from('Making the branch', { do: 'branch', name: name.value }) });
  }
  function askBranches() {
    const search = text({ placeholder: 'Find a branch', 'aria-label': 'Find a branch' });
    const list = h('ul', { className: 'branches' });
    const go = (label, action) => async () => { box.close(); await run(label, action); };
    const paint = () => list.replaceChildren(...data.branches.filter((item) => item.name.toLowerCase().includes(search.value.trim().toLowerCase())).map((item) => {
      const here = item.name === data.branch;
      const extra = h('span', { className: 'row extra', hidden: true },
        !here && h('button', { type: 'button', className: 'quiet', onclick: go('Merging', { do: 'merge', name: item.name }) }, `Merge into ${data.branch}`),
        !item.from && h('button', { type: 'button', className: 'quiet', onclick: () => { box.close(); askRename(item.name); } }, 'Rename'),
        !item.from && !here && h('button', { type: 'button', className: 'quiet danger', onclick: go('Deleting', { do: 'remove', name: item.name }) }, 'Delete'));
      return h('li', {}, h('button', { type: 'button', className: 'name', 'aria-current': here ? 'true' : null, disabled: here, onclick: go('Switching', { do: 'switch', name: item.name }) }, h('span', {}, item.name), h('small', {}, here ? 'You are here' : item.from ? `on ${data.remote?.github ? 'GitHub' : 'the remote'}` : ago(item.at))),
        (!here || !item.from) && h('button', { type: 'button', className: 'quiet', 'aria-label': `More for ${item.name}`, onclick: () => { extra.hidden = !extra.hidden; } }, 'More'), extra);
    }));
    search.addEventListener('input', paint);
    const box = ask({ title: 'Branches', content: [h('p', { className: 'row tight' }, search, h('button', { type: 'button', onclick: () => { box.close(); askBranch(data.branch); } }, 'New branch')), list] });
    paint();
  }
  function askRename(name) {
    const to = text({ value: name, required: true });
    ask({ title: `Rename ${name}`, content: [field('New name', to), h('p', { className: 'muted' }, 'The name on the remote does not change.')], button: 'Rename', go: () => from('Renaming', { do: 'rename', name, to: to.value }) });
  }
  function askDiscard(files) {
    ask({
      title: files.length === 1 ? 'Discard the changes in this file?' : `Discard the changes in ${files.length} files?`,
      content: [h('ul', { className: 'sending' }, files.slice(0, 8).map((file) => h('li', {}, h('code', {}, file))), files.length > 8 && h('li', { className: 'muted' }, `and ${files.length - 8} more`)), h('p', { className: 'muted' }, 'They go back to the last commit. New files are deleted. A copy is kept in case you need it.')],
      button: 'Discard', danger: true, go: () => from('Discarding', { do: 'discard', files }),
    });
  }
  function askRequest() {
    if (!data.github?.user) return askSignIn();
    const { sync, branch, remote, head, history } = data;
    const main = lists?.main ?? remote.main ?? 'main';
    const mine = history.slice(0, Math.max(1, history.findIndex((item) => item.sent)));
    const title = h('input', { value: mine[0]?.title ?? '', required: true });
    const body = h('textarea', { rows: 6, value: mine.length === 1 ? mine[0].body : mine.map((item) => `- ${item.title}`).join('\n') });
    const base = text({ value: main, required: true });
    const draft = h('input', { type: 'checkbox' });
    return ask({
      title: 'Open a pull request?',
      content: [field('Title', title), field('Description', body), field('Into the branch', base), h('label', { className: 'check' }, draft, 'It is a draft'),
        h('p', { className: 'muted' }, `This ${sync.count || !sync.upstream ? `pushes ${branch} to ${remote.github} and ` : ''}opens a pull request that others can see.`)],
      button: 'Open the pull request', go: async () => {
        const answer = await from('Opening the pull request', { do: 'request', id: head, branch, base: base.value.trim(), title: title.value, body: body.value, draft: draft.checked });
        lists = null;
        if (answer.url) ask({ title: 'The pull request is open', content: h('p', {}, link(answer.url, answer.url)) });
      },
    });
  }

  // ---- The page ---------------------------------------------------------------------------

  /** The one button for the remote. It shows the next thing to do. */
  function syncButton() {
    const { remote, sync, branch } = data;
    if (!remote) return ['Publish to GitHub', askPublish];
    if (!branch) return ['Not on a branch', null];
    if (sync.behind) return [`Pull ${plural(sync.behind, 'commit')}`, () => run('Pulling', { do: 'pull' })];
    if (!sync.upstream) return ['Publish the branch', askPush];
    if (sync.count) return [`Push ${plural(sync.count, 'commit')}`, askPush];
    return ['Fetch', () => run('Fetching', { do: 'fetch' })];
  }

  function drawTop() {
    part($('repotop'), [data?.branch, data?.remote, data?.sync.count, data?.sync.behind, data?.sync.upstream, data?.github, busy, practice], () => {
      if (!data) return h('p', { className: 'muted' }, 'Reading the repository');
      const [label, go] = syncButton();
      const main = lists?.main ?? data.remote?.main ?? (/^ma(in|ster)$/.test(data.branch) ? data.branch : null);
      return [
        h('button', { className: 'branch', disabled: Boolean(busy), onclick: askBranches }, h('small', {}, 'Branch'), h('strong', {}, data.branch ?? 'None')),
        !practice && h('button', { className: /^(Push|Publish|Pull)/.test(label) ? 'main' : '', disabled: Boolean(busy) || !go, onclick: go }, busy ?? label),
        practice && busy && h('span', { className: 'muted' }, busy),
        !practice && data.remote?.github && data.branch && data.branch !== main && h('button', { disabled: Boolean(busy), onclick: askRequest }, 'Open a pull request'),
        h('span', { className: 'space' }),
        practice ? h('span', { className: 'muted' }, 'The practice project stays on this computer') : data.remote?.github ? link(web(), data.remote.github) : data.remote ? h('span', { className: 'muted' }, data.remote.url) : null,
        !practice && data.github && !data.github.user && h('button', { onclick: askSignIn }, 'Connect GitHub'),
        !practice && data.github?.user && h('small', {}, `Signed in as ${data.github.user}`),
      ];
    });
    const names = [['changes', 'Changes', data?.files.length], ['history', 'History'], ...(practice ? [] : [['requests', 'Pull requests'], ['issues', 'Issues']])];
    part($('repotabs'), [tab, data?.files.length, practice], () => names.map(([id, name, n]) => h('button', { role: 'tab', 'aria-selected': String(tab === id), onclick: () => open(id) }, name, n ? h('small', {}, String(n)) : null)));
  }

  function open(id) {
    tab = id;
    picked = null;
    detail = null;
    if (id === 'changes' && data?.files.length) pick(data.files[0].file);
    if (id === 'history' && data?.history.length) pick(data.history[0].id);
    if ((id === 'requests' || id === 'issues') && !lists && data?.remote?.github && data.github?.user) {
      run('Asking GitHub', { do: 'lists' }).then((answer) => { lists = answer ?? { requests: [], issues: [], failed: true }; draw(); });
    }
    draw();
  }

  function drawList() {
    const files = data?.files ?? [];
    $('repobody').hidden = tab !== 'changes' && tab !== 'history';
    $('repowide').hidden = !$('repobody').hidden;
    $('commit').hidden = tab !== 'changes' || !files.length;
    if (tab === 'changes') {
      const on = files.filter((item) => !skipped.has(item.file));
      part($('repolist'), ['c', files, [...skipped], picked, data?.aside, data?.merging, Boolean(busy)], () => [
        data?.merging && h('div', { className: 'hint' }, h('p', { className: 'warn' }, files.some((item) => item.kind === 'conflict') ? 'A merge waits for you. Open each file marked Conflict in your editor, choose the right text, and save it.' : 'The conflicts are resolved. Commit to finish the merge.'), h('button', { className: 'quiet', disabled: Boolean(busy), onclick: () => run('Cancelling', { do: 'cancel' }) }, 'Cancel the merge')),
        data?.aside.map((item) => h('div', { className: 'hint' }, h('p', {}, `You put changes aside, ${ago(item.at)}.`), h('button', { className: 'quiet', disabled: Boolean(busy), onclick: () => run('Bringing them back', { do: 'back', id: item.id }) }, 'Bring them back'))),
        files.length ? h('div', { className: 'all' }, h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: on.length > 0, indeterminate: on.length > 0 && on.length < files.length, onchange: () => { skipped = on.length ? new Set(seen) : new Set(); draw(); } }), `${on.length} of ${plural(files.length, 'file')}`),
          !data.merging && h('button', { className: 'quiet', disabled: Boolean(busy), onclick: () => run('Putting them aside', { do: 'aside' }) }, 'Put aside'),
          on.length > 0 && !data.merging && h('button', { className: 'quiet danger', disabled: Boolean(busy), onclick: () => askDiscard(on.map((item) => item.file)) }, 'Discard')) : null,
        files.length ? h('ul', {}, files.map((item) => h('li', { 'data-kind': item.kind, 'aria-current': picked === item.file ? 'true' : null },
          h('input', { type: 'checkbox', checked: !skipped.has(item.file), 'aria-label': `Commit ${item.file}`, onchange: (event) => { skipped[event.target.checked ? 'delete' : 'add'](item.file); draw(); } }),
          h('button', { onclick: () => pick(item.file) }, h('code', {}, item.file), item.warning ? h('small', { className: 'warn' }, item.warning) : h('small', {}, KIND[item.kind])))))
          : data && h('div', { className: 'empty' }, h('h2', {}, 'No changes'), h('p', { className: 'muted' }, 'Everything is committed. When you or an agent changes a file, you see it here.'), h('button', { onclick: () => $('repotabs').querySelectorAll('button')[1]?.click() }, 'See the history')),
      ].flat());
      const save = $('commit').querySelector('.main');
      save.disabled = Boolean(busy) || !on.length || files.some((item) => item.kind === 'conflict') || !$('summary').value.trim();
      save.textContent = `Commit to ${data?.branch ?? 'no branch'}`;
      $('hooks').hidden = !data?.hooks;
    }
    if (tab === 'history') {
      part($('repolist'), ['h', data?.history, picked, Boolean(data?.remote)], () => h('ul', {}, (data?.history ?? []).map((item) => h('li', { 'aria-current': picked === item.id ? 'true' : null },
        h('button', { onclick: () => pick(item.id) }, h('span', {}, item.title), h('small', {}, `${item.by}, ${ago(item.at)}`)), data.remote && !item.sent && h('small', { className: 'good' }, 'Not pushed')))));
    }
    if (tab === 'requests' || tab === 'issues') drawWide();
  }

  function drawWide() {
    part($('repowide'), [tab, lists, data?.remote, data?.github, busy, data?.branch], () => {
      if (!data) return null;
      if (!data.remote) return empty('This project is not on GitHub yet', 'Publish it to use pull requests and issues.', ['Publish to GitHub', askPublish]);
      if (!data.remote.github) return empty('This remote is not GitHub', data.remote.url);
      if (!data.github?.user) return empty('Connect GitHub', 'Sign in to see pull requests and issues.', ['Connect GitHub', askSignIn]);
      if (!lists) return h('p', { className: 'muted' }, 'Asking GitHub');
      const again = h('p', { className: 'row' }, h('button', { disabled: Boolean(busy), onclick: () => { lists = null; open(tab); } }, 'Look again'), tab === 'requests' && data.branch !== lists.main && h('button', { disabled: Boolean(busy), onclick: askRequest }, 'Open a pull request'));
      if (tab === 'requests') {
        return [lists.requests.length ? h('ul', { className: 'list' }, lists.requests.map((item) => h('li', {}, h('div', { className: 'what' }, h('strong', {}, item.title), h('small', {}, `#${item.number} by ${item.by}, ${item.branch} into ${item.base}, ${ago(item.at)}`)),
          item.draft && h('small', {}, 'Draft'), item.checks && h('small', { className: CHECKS[item.checks][0] }, CHECKS[item.checks][1]), item.review && REVIEW[item.review] && h('small', { className: REVIEW[item.review][0] }, REVIEW[item.review][1]),
          h('button', { disabled: Boolean(busy) || item.branch === data.branch, onclick: () => run('Getting the branch', { do: 'take', number: item.number }).then((answer) => answer && banner(`You are on ${answer.repo.branch}.`, 'good')) }, item.branch === data.branch ? 'You are here' : 'Switch to it'),
          h('button', { className: 'main', disabled: Boolean(busy), title: 'Switch to its branch, and let a swarm review what it changes', onclick: () => (item.branch === data.branch ? review() : run('Getting the branch', { do: 'take', number: item.number }).then((answer) => answer && review())) }, 'Review it'), link(item.url, 'Open')))) : empty('No open pull requests', `In ${lists.place ?? data.remote.github}.`), again];
      }
      return [lists.issues.length ? h('ul', { className: 'list' }, lists.issues.map((item) => h('li', {}, h('div', { className: 'what' }, h('strong', {}, item.title), h('small', {}, `#${item.number} by ${item.by}, ${ago(item.at)}${item.labels.length ? `, ${item.labels.join(', ')}` : ''}`)),
        h('button', { onclick: () => giveJob(`${item.title}\n\n${item.body}\n\nThis is issue #${item.number}: ${item.url}`) }, 'Give it to the agents'), link(item.url, 'Open')))) : empty('No open issues', `In ${lists.place ?? data.remote.github}.`),
      lists.issues.length ? h('p', { className: 'muted' }, 'Other people can write issues. You can read and change the text before the agents get it.') : null, again];
    });
  }
  const empty = (title, note, action) => h('div', { className: 'empty' }, h('h2', {}, title), h('p', { className: 'muted' }, note), action && h('button', { className: 'main', onclick: action[1] }, action[0]));

  function drawPane() {
    const commit = tab === 'history' && data?.history.find((item) => item.id === picked);
    part($('repopane'), [tab, picked, detail, commit, Boolean(busy), wide.matches && two()], () => {
      if (!picked) return null;
      const file = detail?.files[detail.at];
      const names = detail?.counts?.map((item) => item.file) ?? [];
      const rows = tab === 'history' ? detail?.files.find((item) => item.name === names[detail.at])?.rows : file?.rows;
      return [
        commit && h('div', { className: 'about' }, h('h2', {}, commit.title), commit.body && h('p', { className: 'body' }, commit.body), h('p', { className: 'row' }, h('small', {}, `${commit.by}, ${new Date(commit.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}, ${commit.id.slice(0, 7)}`),
          commit.id === data.history[0].id && !commit.sent && !commit.first && !commit.merge && !data.merging && h('button', { className: 'quiet', disabled: Boolean(busy), onclick: undo }, 'Undo this commit'),
          !commit.first && !data.merging && h('button', { className: 'quiet', disabled: Boolean(busy), title: 'Makes a new commit that takes these changes back', onclick: () => run('Reversing', { do: 'reverse', id: commit.id }).then((answer) => answer && open('history')) }, 'Reverse it'),
          commit.sent && data.remote?.github && link(`${web()}/commit/${commit.id}`, 'Open on GitHub'))),
        names.length > 1 && h('ul', { className: 'names' }, detail.counts.map((item, index) => h('li', {}, h('button', { 'aria-pressed': String(index === detail.at), onclick: () => { detail = { ...detail, at: index }; draw(); } }, h('code', {}, item.file), h('span', { className: 'good' }, `+${item.added}`), h('span', { className: 'bad' }, `-${item.removed}`))))),
        h('div', { className: 'pane' }, h('div', { className: 'bar' }, h('code', {}, tab === 'history' ? names[detail?.at ?? 0] ?? '' : picked),
          wide.matches && h('button', { className: 'quiet', onclick: () => { localStorage.setItem('diff', two() ? 'one' : 'two'); draw(); } }, two() ? 'One column' : 'Side by side'),
          tab === 'changes' && !data.merging && h('button', { className: 'quiet danger', disabled: Boolean(busy), onclick: () => askDiscard([picked]) }, 'Discard')),
        h('div', { className: 'code', tabIndex: 0, 'aria-label': 'The changed lines' }, detail ? drawDiff(rows ?? [], wide.matches && two()) : null)),
      ];
    });
  }
  const wide = matchMedia('(min-width: 861px)');
  const two = () => localStorage.getItem('diff') === 'two';

  async function undo() {
    const answer = await run('Undoing', { do: 'undo', id: picked });
    if (!answer) return;
    if (!$('summary').value) { $('summary').value = answer.title; $('details').value = answer.body; }
    open('changes');
  }
  $('commit').addEventListener('submit', async (event) => {
    event.preventDefault();
    const files = data.files.map((item) => item.file).filter((file) => !skipped.has(file));
    if (await run('Committing', { do: 'commit', files, title: $('summary').value, body: $('details').value })) { $('summary').value = ''; $('details').value = ''; draw(); }
  });
  $('commit').addEventListener('input', () => draw());

  let practice = false;
  function draw() {
    if (!shown) return;
    drawTop();
    drawList();
    drawPane();
  }

  let fetched = null;
  let last = null;
  const watch = () => { if (shown && !busy && !document.hidden && !document.querySelector('dialog[open]')) load(); };
  setInterval(watch, 5000);
  addEventListener('focus', watch);

  return {
    /** Called for each new state from the server. */
    show(on, view) {
      if (view.project !== project) { project = view.project; data = null; picked = null; detail = null; lists = null; skipped = new Set(); seen = new Set(); tab = 'changes'; $('summary').value = ''; $('details').value = ''; }
      practice = view.practice;
      const opening = on && !shown;
      shown = on;
      const now = `${view.project} ${view.branch} ${view.run?.phase}`;
      if (on && (opening || now !== last)) {
        load().then(() => {
          // Ask the remote once what is new. This only reads.
          if (practice || fetched === project || !data?.remote || view.jobs.length) return;
          fetched = project;
          run('Fetching', { do: 'fetch' }, true);
        });
      }
      last = now;
      draw();
    },
    /** The window that copies a repository from GitHub. */
    clone() {
      const from = text({ required: true, placeholder: 'OWNER/NAME, or an address' });
      const into = text({ value: localStorage.getItem('clones') ?? '~/Projects', required: true });
      const mine = h('div', { className: 'mine' }, h('p', { className: 'muted' }, 'Looking for your repositories'));
      ask({
        title: 'Clone a repository', content: [field('Repository', from), mine, field('Put it in', into)], button: 'Clone', go: async () => {
          await call('clone', { from: from.value, into: into.value });
          localStorage.setItem('clones', into.value);
        },
      });
      call('repositories', {}).then(({ github, list }) => mine.replaceChildren(...(github.user
        ? [h('ul', { className: 'branches' }, list.map((item) => h('li', {}, h('button', { type: 'button', className: 'name', onclick: () => { from.value = item.name; } }, h('span', {}, item.name), h('small', {}, item.isPrivate ? 'Private' : 'Public')))))]
        : [h('p', { className: 'muted' }, 'To see your own repositories here, connect GitHub in a terminal:'), !github.installed && command('brew install gh'), command('gh auth login --web')].filter(Boolean)))).catch(() => mine.replaceChildren());
    },
  };
}
