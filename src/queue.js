// Who may start now. A swarm can have hundreds of agents, but only as many run at once as the
// person, the computer and each service allow. The rest wait here.

import { totalmem } from 'node:os';

const EACH = 400 * 1024 * 1024; // a careful guess for one AI program with its tools
const PAUSE = 2 * 60_000; // after a service says that it is too much, when it gives no time
/** A service that has no more to give, or that we ask too fast. */
export const LIMITED = /rate.?limit|usage limit|too many requests|\b429\b|quota|limit (?:was |is )?reached|hit your limit/i;

/** How many agents this computer can hold: two fifths of its memory. */
export const computerHolds = (memory = totalmem()) => Math.max(2, Math.min(64, Math.floor((memory * 0.4) / EACH)));

export class Queue {
  /** `services` are used in turn. `most` is for all together. */
  constructor({ services, most, now = Date.now }) {
    Object.assign(this, { most, now, running: 0 });
    this.services = new Map(services.map((id) => [id, { id, running: 0, most, until: 0, good: 0 }]));
    this.turn = 0;
  }

  /** The service for the next agent, or null when it must wait. */
  next(only = null) {
    if (this.running >= this.most) return null;
    const list = [...this.services.values()];
    for (let i = 0; i < list.length; i += 1) {
      const service = list[(this.turn + i) % list.length];
      if ((only && !only.includes(service.id)) || service.running >= service.most || service.until > this.now()) continue;
      this.turn = (this.turn + i + 1) % list.length;
      return service.id;
    }
    return null;
  }

  take(id) { this.running += 1; const service = this.services.get(id); if (service) service.running += 1; }
  give(id) { this.running -= 1; const service = this.services.get(id); if (service) service.running -= 1; }

  /** It went well, so after a while the service gets one more place back. */
  good(id) {
    const service = this.services.get(id);
    if (!service) return;
    service.good += 1;
    if (service.most < this.most && service.good >= service.most * 2) { service.most += 1; service.good = 0; }
  }

  /** The service said no. Wait, then go on with half as many. */
  slower(id, until = null) {
    const service = this.services.get(id);
    if (!service) return;
    if (service.until <= this.now()) service.most = Math.max(1, Math.floor(Math.min(service.most, service.running || service.most) / 2));
    service.good = 0;
    service.until = Math.max(service.until, until ?? this.now() + PAUSE);
  }

  /** When no service can take an agent now: the first time that one can. */
  get waitsUntil() {
    const times = [...this.services.values()].map((service) => service.until);
    return times.length && times.every((time) => time > this.now()) ? Math.min(...times) : null;
  }
}
