#!/bin/bash
# Makes the rewrite the whole repository: next/ moves to the root, and the app
# that was there goes. See README.md in this folder.
#
#   next/tools/cutover/run.sh                 everything
#   next/tools/cutover/run.sh --before-patch  what by-hand.patch is applied to
#
# It needs a checkout without changes. It commits nothing.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if [[ -n $(git status --porcelain) ]]; then
  echo "Commit what is changed first." >&2
  exit 1
fi

# The folder of this script goes too.
own=$(mktemp -d)
trap 'rm -r "$own"' EXIT
cp next/tools/cutover/{links.ts,by-hand.patch} "$own"
git ls-files > "$own/before"

# What stays. Everything else is still there with the tag legacy-final.
stays=(
  'next/'
  'tests/integration/(scenarios|fixtures)/'
  'docs/acceptance/rewrite-'
  'docs/superpowers/plans/(2026-12-[0-9]+-.*rewrite|2026-10-27-application-migration-policy)'
  'scripts/railway-deploy\.'
  '\.github/(dependabot|workflows/(next|deploy-pr-acceptance|deploy-railway|release)\.yml)'
  '(design_v2\.md|AGENTS\.md|compose\.yaml|\.env\.example|\.nvmrc|\.npmrc)$'
)
git ls-files | grep -vE "^($(IFS='|'; echo "${stays[*]}"))" | tr '\n' '\0' | xargs -0 git rm -q --

# What only compared the two apps.
git mv next/tools/parity/accounts.ts next/tools/load/accounts.ts
git rm -rq next/tools/parity next/tools/cutover next/spec/parity-inventory.md \
  tests/integration/scenarios/serve.ts

move() {
  if [[ -e $2 ]]; then
    echo "$2 is there already." >&2
    exit 1
  fi
  mkdir -p "$(dirname "$2")"
  git mv "$1" "$2"
}
move tests/integration/scenarios scenarios
move tests/integration/fixtures scenarios/fixtures
move scripts/railway-deploy.mjs next/tools/deploy/railway.ts
move scripts/railway-deploy.test.mjs next/tools/deploy/railway.test.ts
move .github/workflows/next.yml .github/workflows/ci.yml
move design_v2.md docs/archive/design_v2.md
for entry in $(git ls-files next/docs | cut -d/ -f3 | sort -u); do move "next/docs/$entry" "docs/$entry"; done
git ls-files next | cut -d/ -f2 | sort -u | while read -r entry; do git mv "next/$entry" "$entry"; done

# The scenarios take the test systems and the types from the packages.
sed -i -E '
  s#"(\.\./)+src/systems/implementation/package/fixtures/[a-z0-9-]+\.js"#"@sweetroll/rules/fixtures"#
  s#"(\.\./)+src/systems/implementation/package/schema/[a-z]+\.js"#"@sweetroll/rules/schema"#
  s#"(\.\./)+src/systems/implementation/package/canonical\.js"#"@sweetroll/rules/authoring"#
  s#"(\.\./)+src/systems/implementation/rules/result\.js"#"@sweetroll/rules/language"#
  s#"(\.\./)+src/systems/runtime\.js"#"@sweetroll/rules"#
  s#"(\.\./)+src/systems/physical-dice/normals\.js"#"@sweetroll/rules/dice"#
  s#"\.\./fixtures/#"./fixtures/#
  s#"(\./[a-z/-]+)\.js"#"\1.ts"#
' $(git ls-files 'scenarios/*.ts')

# There is one app to try them on.
sed -i -E '
  s#\}, \{ targets: \["old", "next"\] \}\);#});#
  s#, targets: \["old", "next"\]##
  s#targets: \["(old", ")?next"\], ##
' $(git ls-files 'scenarios/*.test.ts')

node "$own/links.ts" "$own/before"
npm ci --no-audit --no-fund > /dev/null
npx biome check --write --linter-enabled=false scenarios tools > /dev/null
git add -A
# Folders that only had files which are not kept.
find . -type d -empty -not -path './.git/*' -not -path '*/node_modules/*' -delete

if [[ ${1:-} == --before-patch ]]; then exit; fi
git apply --index "$own/by-hand.patch"
npm ci --no-audit --no-fund > /dev/null
echo "Done. Look at it with: git diff --cached --stat -M"
