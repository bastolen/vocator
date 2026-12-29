/** The titles Dependabot writes can be longer than commitlint allows, and can't be changed. */
const isDependabotBump = (message) => /^ci\(deps\): bump /.test(message);

export default {
  extends: ['@commitlint/config-conventional'],
  ignores: [isDependabotBump],
};
