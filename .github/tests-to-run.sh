#!/usr/bin/env bash
# Reads the names of the changed files, one per line, and says which tests a pull request needs:
#
#   tests=false    only the documentation or the linters changed, so no tests at all
#   ui-kit=false   nothing changed that the UI kit is made of, so not the tests of its stories
#   image=false    nothing changed that is in the Docker image, so not check-image.sh
#
# Only files that are named here can skip something. Any other file, such as a workflow, the
# lockfile or a new folder, runs every test.
set -euo pipefail

tests=false
ui_kit=false
image=false
files=0

while IFS= read -r file; do
  files=$((files + 1))
  case "$file" in
    *.test.ts | *.test.tsx | *.stories.tsx | examples/* | docs/* | website/* | *.md) ;;
    .husky/* | .vscode/* | eslint.* | lint-staged.config.mjs | prettier.config.mjs | .prettierignore) ;;
    .git-blame-ignore-revs | stylelint.config.mjs | vitest.config.ts | compose.dev.yaml) ;;
    *) image=true ;;
  esac
  case "$file" in
    docs/* | website/* | README.md | CONTRIBUTING.md | CODE_OF_CONDUCT.md | SECURITY.md | PLUGIN_EXCEPTION.md | AGENTS.md | CLAUDE.md) ;;
    .husky/* | .vscode/* | eslint.config.mjs | eslint.logic-comments.mjs) ;;
    lint-staged.config.mjs | prettier.config.mjs | .prettierignore | .git-blame-ignore-revs | stylelint.config.mjs) ;;
    install.sh | server/* | web/* | emails/* | plugin-kit/* | examples/*) tests=true ;;
    *)
      tests=true
      ui_kit=true
      ;;
  esac
done

# No files at all means that something went wrong with the list.
if ((files == 0)); then
  tests=true
  ui_kit=true
  image=true
fi

echo "tests=$tests"
echo "ui-kit=$ui_kit"
echo "image=$image"
