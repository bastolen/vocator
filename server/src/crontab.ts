/** How many times an hour the frequent commands can run. Each divides an hour evenly, as in install.sh. */
export const timesPerHour = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60];

/** In the order that they need from each other. What is on one line starts together. */
const frequent = [
  ['import:run', 'bulk-change:run'],
  ['bounce:read', 'form:entry:retry'],
  ['segment:update'],
  ['campaign:run'],
  ['email:send', 'duplicate:find'],
];
const daily = [
  { at: '0 3', name: 'cleanup:run' },
  { at: '30 3', name: 'form:entry:clean-up' },
  { at: '45 3', name: 'visit:clean-up' },
  { at: '0 4', name: 'bin:clean-up' },
  { at: '30 7', name: 'domain:check' },
  { at: '0 8', name: 'api:app:notify' },
];

export const frequentCount = frequent.flat().length;
export const dailyCount = daily.length;

/** Whether a folder can be in a crontab, where ' and % mean something else. */
export const isCrontabFolder = (folder: string) => /^\/[^'%\n]*$/.test(folder);

/** The same lines as `write_crontab` in install.sh, which install.test.ts checks. */
export function writeCrontab({
  folder,
  times,
  start,
}: {
  folder: string;
  times: number;
  /** What goes in front of the name of a command. */
  start: string;
}) {
  const every = 60 / times;
  const line = (time: string, name: string, seconds = 0) =>
    `${time} ${seconds ? `sleep ${seconds}; ` : ''}cd '${folder}' && ${start}${name} > /dev/null`;
  // A minute apart, or some seconds when they run more often than every 5 minutes.
  const minutes = (step: number) => {
    const first = every >= 5 ? step : 0;
    if (every === 60) {
      return first;
    }
    if (every === 1) {
      return '*';
    }
    return first ? `${first}-59/${every}` : `*/${every}`;
  };
  return [
    `# Vocator in ${folder}`,
    ...frequent.flatMap((names, step) =>
      names.map((name) =>
        line(`${minutes(step)} * * * *`, name, every >= 5 ? 0 : (step * every * 60) / 5),
      ),
    ),
    ...daily.map(({ at, name }) => line(`${at} * * *`, name)),
  ].join('\n');
}
