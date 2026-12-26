// Made-up web pages for practising research with a swarm. No library, town or number in them is real.
// The scripted agents search them for words, so each quote in the report is really in a page.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const QUESTION = 'Do longer opening hours bring more people to small libraries?';

const TOWNS = ['Alder', 'Birch', 'Cedar', 'Dale', 'Elm', 'Fern', 'Glen', 'Hazel', 'Iris', 'Juno', 'Kestrel', 'Larch', 'Maple', 'North', 'Oak', 'Pine', 'Quarry', 'Rowan', 'Sedge', 'Thorn', 'Upton', 'Vale', 'Willow', 'Yew'];
const KINDS = ['yearly report', 'council paper', 'news article', 'student project'];

function page(town, n) {
  const grew = n % 3 !== 2;
  return [
    '---', `title: ${town} library, ${KINDS[n % 4]}`, `address: https://${town.toLowerCase()}-library.example/${KINDS[n % 4].replace(' ', '-')}`, `date: ${2019 + (n % 6)}-${String((n % 12) + 1).padStart(2, '0')}`, '---',
    '_This page is made up for practice._', '',
    `The library in ${town} has been open until nine in the evening since the spring.`,
    grew ? `In the first year, visits rose by ${6 + ((n * 7) % 19)}% compared with the year before.` : 'In the first year, visits stayed the same as the year before.',
    n % 4 === 0 ? 'In the same months, the city also opened a new bus stop at the door.' : null,
    n % 5 === 1 ? 'The late hours needed two more people at the desk on each evening.' : null,
    n % 5 === 3 ? 'After six, the building runs with self-service machines and no staff.' : null,
    n % 6 === 2 ? 'Visits are counted by a door counter, so one person who leaves and returns counts twice.' : null,
    n === 11 ? 'Twice as many young people come in the evening. This is a forecast from the plan, and nobody has counted it yet.' : null,
    n === 19 ? 'This article was written by the company that sells the door system for late hours.' : null,
  ].filter((line) => line !== null).join('\n');
}

export function writePages(folder) {
  mkdirSync(join(folder, 'sources'), { recursive: true });
  TOWNS.forEach((town, n) => writeFileSync(join(folder, 'sources', `${String(n + 1).padStart(2, '0')}-${town.toLowerCase()}.md`), `${page(town, n)}\n`));
}

export const ANGLES = [
  { title: 'What it reports', ask: 'What does the page say happened after the change?' },
  { title: 'What speaks against it', ask: 'What in the page does not fit the idea that longer hours bring more people?' },
  { title: 'How it was measured', ask: 'How were visits counted, and what else changed in the same time?' },
  { title: 'Who says it', ask: 'Who wrote the page, and what do they gain from it?' },
];

export const CLAIMS = {
  more: { title: 'Visits rose after the hours became longer', level: 'high', angle: 'What it reports', find: /visits rose by \d+%/ },
  youth: { title: 'Twice as many young people come in the evening', level: 'high', angle: 'What it reports', find: /Twice as many young people/ }, // a forecast, for the second look to find
  alone: { title: 'Late hours can run without staff', level: 'medium', angle: 'What it reports', find: /self-service machines/ },
  same: { title: 'Visits stayed the same', level: 'high', angle: 'What speaks against it', find: /visits stayed the same/ },
  staff: { title: 'Late hours need more staff', level: 'medium', angle: 'What speaks against it', find: /more people at the desk/ },
  other: { title: 'Something else changed in the same months', level: 'high', angle: 'How it was measured', find: /city also opened/ },
  door: { title: 'The counter counts visits and not people', level: 'low', angle: 'How it was measured', find: /door counter/ },
  seller: { title: 'The writer sells what the page recommends', level: 'medium', angle: 'Who says it', find: /company that sells/ },
};
