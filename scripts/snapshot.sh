#!/usr/bin/env bash
set -euo pipefail

# Keep both the object database and authentication outside the agent workspace.
repo=$(mktemp -d "${RUNNER_TEMP:?}/markitdown.XXXXXXXX")
trap 'rm -rf -- "$repo"' EXIT
git init --quiet --bare "$repo"
auth=$(printf 'x-access-token:%s' "${SOURCE_TOKEN:?}" | base64 -w0)
unset SOURCE_TOKEN
echo "::add-mask::$auth"
GIT_AUTH_HEADER="Authorization: Basic $auth" GIT_TERMINAL_PROMPT=0 \
  git -C "$repo" --config-env=http.https://github.com/.extraheader=GIT_AUTH_HEADER \
  fetch --depth=1 --no-tags https://github.com/ynonp/markitdown.git refs/heads/main
unset auth

dest=/tmp/gh-aw/agent/source
mkdir -p "$(dirname "$dest")"
mkdir "$dest"
git -C "$repo" archive FETCH_HEAD | tar -x -C "$dest"
test -f "$dest/packages/markitdown/pyproject.toml"
test ! -e "$dest/.git"
