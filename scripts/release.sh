#!/bin/sh
# release.sh patch|minor|major
#   Release the next version: test what is committed, set the version in
#   plugin.json, tag it, and push main and the tag. People install explaincast
#   from main, so the push is the release.
# release.sh next patch|minor|major
#   Only print that version.
set -e
cd "$(dirname "$0")/.."

PLUGIN=.claude-plugin/plugin.json
# What was out before releases had tags.
FIRST=0.1.0

fail() {
  echo "error: $1" >&2
  exit 1
}

latest() {
  git tag -l 'v[0-9]*' --sort=-v:refname | head -1
}

next() {
  tag=$(latest)
  version="${tag#v}"
  version="${version:-$FIRST}"
  major="${version%%.*}"
  rest="${version#*.}"
  minor="${rest%%.*}"
  patch="${rest#*.}"
  case "$1" in
    patch) echo "$major.$minor.$((patch + 1))" ;;
    minor) echo "$major.$((minor + 1)).0" ;;
    major) echo "$((major + 1)).0.0" ;;
    *) fail "say patch, minor or major (got '$1')" ;;
  esac
}

if [ "$1" = "next" ]; then
  NEXT=$(next "$2")
  echo "v$NEXT"
  exit 0
fi

next "$1" >/dev/null
[ "$(git branch --show-current)" = "main" ] || fail "switch to the main branch first"
[ -z "$(git status --porcelain)" ] || fail "commit your changes first, then release"
git fetch --quiet --tags origin main || fail "GitHub couldn't be reached"
git merge-base --is-ancestor origin/main HEAD || fail "GitHub has newer commits on main: pull them first"

LATEST=$(latest)
if [ -n "$LATEST" ] && [ "$(git rev-list --count "$LATEST..HEAD")" = "0" ]; then
  fail "nothing has changed since $LATEST"
fi
NEXT=$(next "$1")
TAG="v$NEXT"
SET=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$PLUGIN")
[ "$(printf '%s\n%s\n' "$SET" "$NEXT" | sort -V | tail -1)" = "$NEXT" ] ||
  fail "$PLUGIN already says v$SET, so $TAG would go backwards: pick a bigger step"
echo "${LATEST:-v$FIRST} -> $TAG"

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
check() {
  echo "$1…"
  shift
  "$@" >"$WORK/log" 2>&1 || {
    tail -30 "$WORK/log" >&2
    fail "nothing was released"
  }
}
check "Running the tests" node --test test/*.test.js
check "Making the sample video" node .github/render-sample.js "$WORK/video"

node -e '
  const [file, version] = process.argv.slice(1);
  const fs = require("fs");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/("version": *")[^"]*/, `$1${version}`));
' "$PLUGIN" "$NEXT"
if [ -n "$(git status --porcelain -- "$PLUGIN")" ]; then
  git commit --quiet -m "chore(release): $TAG" -- "$PLUGIN"
fi
git tag -a "$TAG" -m "$TAG"
if ! git push --quiet --atomic origin main "$TAG"; then
  git tag -d "$TAG" >/dev/null
  fail "GitHub didn't take the push, so nothing was released. Try again."
fi
gh release create "$TAG" --verify-tag --generate-notes >/dev/null ||
  echo "warning: $TAG is out, but without a page on GitHub. Add it with: gh release create $TAG --generate-notes" >&2
echo "Released $TAG"
