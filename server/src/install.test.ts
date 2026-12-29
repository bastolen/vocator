import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'vitest';

import { commands } from './commands.ts';
import { timesPerHour, writeCrontab } from './crontab.ts';

const root = new URL('../../', import.meta.url).pathname;
let folder: string;
let count = 0;

beforeAll(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'vocator-install-')));
  await mkdir(join(folder, 'bin'));
  // The script only asks Docker whether it runs and what is there already.
  await writeFile(join(folder, 'bin/docker'), '#!/bin/sh\nexit 0\n');
  await chmod(join(folder, 'bin/docker'), 0o755);
});

afterAll(() => rm(folder, { recursive: true }));

/** Runs install.sh in a new folder, with these answers and the default for the others. */
async function install(answers: Record<string, string> = {}) {
  const own = join(folder, `vocator-${++count}`);
  await mkdir(own);
  const { status, stderr } = spawnSync('sh', [join(root, 'install.sh')], {
    cwd: own,
    encoding: 'utf8',
    env: {
      PATH: `${folder}/bin:${process.env.PATH}`,
      ...{ VOCATOR_ASK: 'no', VOCATOR_VERSION: '1.2.3', VOCATOR_PORT: '47213' },
      ...answers,
    },
  });
  const read = (name: string) => readFile(join(own, name), 'utf8').catch(() => undefined);
  return { status, stderr, read };
}

/** The minutes, seconds and name of each command in the crontab. */
async function crontab(times: string) {
  const { read } = await install({ VOCATOR_TIMES_PER_HOUR: times });
  const lines = (await read('crontab.txt'))?.trim().split('\n').slice(1) ?? [];
  return lines.map((line) => {
    const [, time, , seconds, name] =
      line.match(/^((\S+ ){4}\S+) (?:sleep (\d+); )?cd .* vocator (\S+) > \/dev\/null$/) ?? [];
    return { time, seconds: Number(seconds ?? 0), name };
  });
}

test('the crontab has every command that has to run on a schedule', async () => {
  const scheduled = commands.filter((command) => 'scheduled' in command && command.scheduled);
  const names = (await crontab('12')).map(({ name }) => name);
  expect(names.toSorted()).toEqual(scheduled.map(({ name }) => name).toSorted());
});

test('the commands start after each other, in the order that they need', async () => {
  const order = ['import:run', 'bounce:read', 'segment:update', 'campaign:run', 'email:send'];
  const timesOf = async (times: string) => {
    const lines = await crontab(times);
    return order.map((name) => {
      const line = lines.find((line) => line.name === name);
      return `${line?.time?.split(' ')[0]} +${line?.seconds}`;
    });
  };
  expect(await timesOf('12')).toEqual([
    '*/5 +0',
    '1-59/5 +0',
    '2-59/5 +0',
    '3-59/5 +0',
    '4-59/5 +0',
  ]);
  expect(await timesOf('1')).toEqual(['0 +0', '1 +0', '2 +0', '3 +0', '4 +0']);
  expect(await timesOf('60')).toEqual(['* +0', '* +12', '* +24', '* +36', '* +48']);
  expect(await timesOf('30')).toEqual(['*/2 +0', '*/2 +24', '*/2 +48', '*/2 +72', '*/2 +96']);
});

test('the setup shows the same lines as the script writes', async () => {
  const start = `${folder}/bin/docker compose exec -T app vocator `;
  for (const times of timesPerHour) {
    const { read } = await install({ VOCATOR_TIMES_PER_HOUR: String(times) });
    const own = join(folder, `vocator-${count}`);
    expect(await read('crontab.txt')).toBe(`${writeCrontab({ folder: own, times, start })}\n`);
  }
});

test('an answer that is not right writes nothing', async () => {
  const wrong: Record<string, string>[] = [
    { VOCATOR_PORT: '70000' },
    { VOCATOR_URL: 'http://vocator.example.com' },
    { VOCATOR_URL: 'https://example.com/vocator' },
    { VOCATOR_DATABASE: 'own' },
    { VOCATOR_DATABASE: 'own', VOCATOR_DATABASE_URL: "postgres://a:b'c@host/vocator" },
    { VOCATOR_EMAIL: 'smtp' },
    { VOCATOR_EMAIL: 'ses', VOCATOR_SES_ACCESS_KEY_ID: 'short' },
    { VOCATOR_TIMES_PER_HOUR: '7' },
  ];
  for (const answers of wrong) {
    const { status, stderr, read } = await install(answers);
    expect(status, JSON.stringify(answers)).toBe(1);
    expect(stderr).toMatch(/VOCATOR_\w+: /);
    expect(await read('.env')).toBeUndefined();
  }
});

test('the settings in .env.example and in the install script are the same', async () => {
  const optional = (text = '') => text.slice(text.indexOf('# What sends invitations')).trim();
  const { read } = await install();
  const example = await readFile(join(root, '.env.example'), 'utf8');
  expect(optional(await read('.env'))).toBe(optional(example));
});
