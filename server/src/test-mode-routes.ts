import { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { inEnv } from './settings.ts';
import { countRunning, pauseRunning, remember, type Running } from './test-mode-end.ts';
import { TestAddresses, type TestMode, type TestState } from './test-mode.ts';

const Change = z.object({
  isOn: z.boolean(),
  /** Saved without what someone pasted around them. */
  addresses: TestAddresses,
  sendsData: z.boolean(),
  /** Of the setting that they saw. */
  version: z.int(),
  /** Whether what would send to real people pauses first, when it is turned off. */
  pause: z.boolean().default(true),
});

export interface TestModeSettings extends TestState {
  version: number;
  inEnv: boolean;
  /** What would go on for real people. */
  running: Running;
}

interface Options {
  db: Kysely<Database>;
  testMode: TestMode;
}

/** The routes for test mode, at `/auth/api/test-mode`. Only for administrators. */
export function testModeRouter({ db, testMode }: Options) {
  const router = Router();

  router.get('/', async (_request, response) => {
    response.json({
      ...(await testMode.current()),
      version: (await testMode.saved()).version,
      inEnv: Boolean(testMode.env),
      running: await countRunning(db),
    } satisfies TestModeSettings);
  });

  router.put('/', async (request, response) => {
    if (testMode.env) {
      throw inEnv();
    }
    const { isOn, addresses, sendsData, version, pause } = Change.parse(request.body);
    const before = await testMode.current();
    await db.transaction().execute(async (transaction) => {
      const write = (kind: Kind, details: Record<string, unknown>) =>
        record(transaction, {
          ...{ kind, userId: request.user.id, address: request.ip, details },
        });
      const list = addresses.join(', ');
      const data = sendsData ? 'on' : 'off';
      const texts = { on: isOn ? 'on' : 'off', addresses: list, data };
      await testMode.save(transaction, texts, version);
      await remember(transaction, isOn);
      if (isOn && !before.isOn) {
        await write('test-mode.on', { allowed: list });
      }
      const was = before.addresses.join(', ');
      if (before.isOn === isOn && was !== list) {
        await write('test-mode.addresses', { from: was, to: list });
      }
      if (before.sendsData !== sendsData) {
        await write('test-mode.data', { from: before.sendsData ? 'on' : 'off', to: data });
      }
      if (!isOn && before.isOn) {
        const paused = pause && (await pauseRunning(transaction, request.user.id));
        await write('test-mode.off', { ...paused });
      }
    });
    response.json({});
  });

  return router;
}
