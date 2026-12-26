// The person's main agent, shared by the Quantshell apps on this computer. In Quantshell
// this tool it is the lead. docs/agent-file.md describes the file.
//
// Another app can change the file, so its text is from outside: this tool shows the
// instructions and notes to the person before it first uses them, and again when they
// have changed. The text can never give an agent more tools or permissions.

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { LOOKS, PATTERNS } from '../art/bees/animals.js';
import { loadConfig, saveSetting } from './config.js';
import { clip, oneLine } from './text.js';

const COLOURS = ['fur', 'markings', 'ears', 'eyes'];
const FIRST = { format: 'quantshell-agent', version: 1, name: 'Marmalade', look: LOOKS.Marmalade, instructions: '', service: null, model: null, notes: [] };
const file = () => (process.env.QUANTSHELL_PRAXIS_HOME ? join(process.env.QUANTSHELL_PRAXIS_HOME, 'agent.json') : join(homedir(), '.quantshell', 'agent.json'));

function checkLook(look) {
  if (!PATTERNS.includes(look?.pattern) || !COLOURS.every((part) => /^#[0-9a-f]{6}$/i.test(look[part]))) throw new Error('This look is not valid.');
  return look; // other parts, such as a hat, are for other apps
}

function read() {
  if (!existsSync(file())) return null;
  let saved;
  try { saved = JSON.parse(readFileSync(file(), 'utf8')); } catch { throw new Error(`${file()} is not valid JSON.`); }
  if (saved?.format !== FIRST.format || !(saved.version <= FIRST.version)) throw new Error(`${file()} is not an agent file that this version can read.`);
  const agent = { ...FIRST, ...saved };
  checkLook(agent.look);
  agent.name = oneLine(agent.name, 40) || FIRST.name;
  agent.instructions = clip(agent.instructions, 4000);
  agent.notes = (Array.isArray(agent.notes) ? agent.notes : []).slice(0, 50).map((note) => oneLine(note, 400));
  return agent;
}

const mark = ({ instructions, notes }) => createHash('sha256').update(JSON.stringify([instructions, notes])).digest('hex');
const approve = (agent) => saveSetting('agent', { approved: mark(agent) });

/** The agent to use now, and the one in the file if the person has not seen it yet. */
export function loadAgent() {
  let found;
  try { found = read(); } catch (error) { return { ...FIRST, problem: error.message }; }
  if (!found) return { ...FIRST };
  if (loadConfig().agent.approved === mark(found)) return found;
  return { ...FIRST, offered: { name: found.name, look: found.look, instructions: found.instructions, notes: found.notes, mark: mark(found) } };
}

/** The person read the text and said yes. `seen` proves that it is still the same text. */
export function acceptAgent(seen) {
  const found = read();
  if (!found || mark(found) !== seen) throw new Error('The agent file has changed. Read it again.');
  approve(found);
  return loadAgent();
}

/** Change the name, look or instructions. Fields that this app does not know are kept. */
export function saveAgent({ name, look, instructions }) {
  const now = loadAgent();
  if (now.offered) throw new Error('Decide first if you want to use the agent from your other Quantshell app.');
  if (now.problem) throw new Error(now.problem);
  const agent = { ...now, id: now.id ?? randomUUID(), updated: new Date().toISOString() };
  if (name !== undefined) agent.name = oneLine(name, 40).trim() || agent.name;
  if (look !== undefined) agent.look = checkLook({ ...agent.look, ...look });
  if (instructions !== undefined) agent.instructions = clip(instructions, 4000);
  mkdirSync(dirname(file()), { recursive: true, mode: 0o700 });
  // A new file that takes the old one's place, so that no app reads half a file.
  const part = `${file()}.${process.pid}.new`;
  writeFileSync(part, `${JSON.stringify(agent, null, 2)}\n`, { mode: 0o600 });
  renameSync(part, file());
  approve(agent);
  return loadAgent();
}
