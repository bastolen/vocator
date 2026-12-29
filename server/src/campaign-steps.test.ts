import { expect, test } from 'vitest';
import { z } from 'zod';

import type { CampaignStep } from './campaign-content.ts';
import { createCampaignSteps } from './campaign-steps.ts';

const tools = {
  ...{ db: undefined as never, fields: [], subjects: [], timeZone: 'Europe/Amsterdam' },
  ...{ followed: async () => undefined, starts: new Map(), hosts: [] },
};

test('a step of a plugin can split, with the paths that its settings say', async () => {
  const steps = createCampaignSteps();
  steps.add('courses:level', {
    settings: z.object({ levels: z.array(z.string()) }),
    paths: ({ levels }: { levels: string[] }) => [...levels, 'else'],
    uses: () => [{ type: 'segment', id: 'students' }],
  });
  const step = (...ids: string[]): CampaignStep => ({
    ...{ id: 'level', type: 'courses:level', settings: { levels: ['easy'] } },
    paths: ids.map((id) => ({ id, steps: [] })),
  });
  expect(await steps.findProblems([step('easy', 'else')], tools)).toEqual([]);
  expect(await steps.findProblems([step('easy', 'hard', 'else')], tools)).toMatchObject([
    { at: 'level', problem: 'broken' },
  ]);
  // Also when it is on a path itself.
  const around: CampaignStep = {
    ...{ id: 'around', type: 'random' },
    settings: {
      paths: [
        { id: 'a', percent: 50 },
        { id: 'b', percent: 50 },
      ],
    },
    paths: [
      { id: 'a', steps: [step('easy', 'else')] },
      { id: 'b', steps: [] },
    ],
  };
  expect(steps.usesOf([around])).toEqual([{ type: 'segment', id: 'students' }]);
});
