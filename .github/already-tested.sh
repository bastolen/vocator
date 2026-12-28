#!/usr/bin/env bash
# Says whether a pull request already passed CI with exactly these files:
#
#   .github/already-tested.sh <tree>
#
# <tree> is Git's hash of all files in a commit (git rev-parse 'HEAD^{tree}'), so one changed letter
# makes another hash. A pull request that passes leaves an artifact with that hash in its name,
# see the last job of ci.yml. When anything is unclear, the answer is no and every test runs.
#
# TODO: remove this when the repository is public, see ci.yml.
set -euo pipefail

name="tested-${1:?No tree}"
# Someone else's copy of the repository can put anything in an artifact, so those don't count.
found=$(
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$name&per_page=100" --jq '
    [.artifacts[] | select(
      .expired == false and
      .workflow_run.head_repository_id != null and
      .workflow_run.head_repository_id == .workflow_run.repository_id
    )] | length'
) || found=0

[[ "$found" =~ ^[1-9][0-9]*$ ]]
