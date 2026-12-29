/**
 * Starts the database and the inbox for `pnpm dev`. A git worktree uses those of the main folder.
 * With the compose file of its own folder, Docker would replace them, with an empty database.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '../..');
const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
  cwd: here,
  encoding: 'utf8',
});
// In a worktree this is the .git of the main folder. A copy without git only has itself.
const main = git.status === 0 ? resolve(git.stdout.trim(), '..') : here;
const folder = existsSync(join(main, 'compose.dev.yaml')) ? main : here;

const { status } = spawnSync(
  'docker',
  [
    ...['compose', '--project-directory', folder, '--file', join(folder, 'compose.dev.yaml')],
    ...['up', '--detach', '--wait'],
  ],
  { stdio: 'inherit' },
);
process.exitCode = status ?? 1;
