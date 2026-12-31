import type { PluginContext } from '@vocator/plugin-kit/server';

const week = 7 * 24 * 60 * 60_000;

/** Says that points end a week after someone got them. Nothing really happens then. */
export function addPlannedLines({ addPlanned }: PluginContext) {
  addPlanned('points', {
    permission: 'test-plugin.view',
    // Points belong to a contact, and not to a colleague.
    reach: false,
    async load({ db, contactId }) {
      const found = await db
        .selectFrom('testPluginPoints')
        .select(['points', 'at'])
        .where('contactId', '=', contactId)
        .where('points', '>', 0)
        .executeTakeFirst();
      if (!found) {
        return [];
      }
      const { points, at } = found;
      return [
        {
          icon: 'calendar',
          ...{
            title: `Test points end: ${points}`,
            titles: { nl: `Testpunten vervallen: ${points}` },
          },
          ...{ detail: 'Points · Test plugin', details: { nl: 'Punten · Testplugin' } },
          at: new Date(at.getTime() + week),
          // To see what that looks like.
          paused: points >= 5,
          ...{ action: 'Go to test plugin', actions: { nl: 'Naar de testplugin' } },
          to: '/plugins/test-plugin',
          ...{ choices: ['end'], item: String(points) },
        },
      ];
    },
  });
}
