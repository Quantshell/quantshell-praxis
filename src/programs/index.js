// Every AI service sits behind the same small interface, so that others can be added:
//
//   id, name, signIn      how to show it, and how the person signs in
//   find()                { version } if its program is installed, otherwise null
//   signedIn()            true or false as its program says, or null if that is not known; left out if it cannot say
//   patience              how long one tool call can take, in milliseconds; after it, the result comes as a message
//   caution               what the person must know first; such a service is never chosen by default
//   keyOnly               true when it works only with an API key
//   allowance()           [{ name, used (percent), resetsAt (ms) }], or null if not reported now;
//                         null in place of the function when the service offers no way to read it
//   small                 its small, cheap model, for a swarm; left out if the service has no fixed name for one
//   start(spec, emit)     starts an agent; returns { send(text), end(), stop() }
//
// start() emits: session, action, text, note, usage, cost, limit, idle (a turn ended), exit.

import { claude } from './claude.js';
import { codex } from './codex.js';
import { grok } from './grok.js';
import { practice } from './practice.js';
import { mistral, nvidia } from './vibe.js';

export const programs = { claude, codex, grok, mistral, nvidia };
export const getProgram = (id) => (id === 'practice' ? practice : programs[id]);
