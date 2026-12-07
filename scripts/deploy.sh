#!/usr/bin/env bash
# Deploys Undercup with gnokey: registers the nym-undercup001 namespace for
# the key, then uploads the two packages and the realm.
#
#   scripts/deploy.sh <key-name>
#
# Defaults to the Onyx testnet. Override with:
#   UNDERCUP_REMOTE   node RPC        (https://rpc.onyx.testnets.gno.land:443)
#   UNDERCUP_CHAIN    chain id        (onyx-1)
#   UNDERCUP_HOME     gnokey home     (gnokey's default)
#   UNDERCUP_NAME     namespace       (nym-undercup001)
# Set UNDERCUP_PASS_FILE to read the key's password from a file instead of
# typing it for each transaction.
set -euo pipefail

KEY=${1:?usage: scripts/deploy.sh <key-name>}
REMOTE=${UNDERCUP_REMOTE:-https://rpc.onyx.testnets.gno.land:443}
CHAIN=${UNDERCUP_CHAIN:-onyx-1}
NAME=${UNDERCUP_NAME:-nym-undercup001}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
HOME_FLAG=()
[[ -n "${UNDERCUP_HOME:-}" ]] && HOME_FLAG=(-home "$UNDERCUP_HOME")

tx() {
  local args=("$@" ${HOME_FLAG[@]+"${HOME_FLAG[@]}"} -broadcast -chainid "$CHAIN" -remote "$REMOTE")
  if [[ -n "${UNDERCUP_PASS_FILE:-}" ]]; then
    gnokey maketx "${args[@]}" -insecure-password-stdin "$KEY" <"$UNDERCUP_PASS_FILE"
  else
    gnokey maketx "${args[@]}" "$KEY"
  fi
}

query() {
  gnokey query "$1" -data "$2" -remote "$REMOTE" 2>&1 || true
}

who=$(query vm/qeval "gno.land/r/sys/users.ResolveName(\"$NAME\")")
if grep -q "(nil \*" <<<"$who"; then
  echo "== registering $NAME"
  tx call -pkgpath gno.land/r/sys/namereg/v0 -func Register -args "$NAME" \
    -gas-fee 50000ugnot -gas-wanted 50000000
elif grep -q "UserData" <<<"$who"; then
  echo "== $NAME is already registered"
else
  echo "cannot read the name registry: $who" >&2
  exit 1
fi

for pkg in p/cup:p/$NAME/cup p/liarsdice:p/$NAME/liarsdice r/undercup:r/$NAME/undercup; do
  dir=${pkg%%:*}
  path=gno.land/${pkg#*:}
  if query vm/qfile "$path" | grep -q "gnomod.toml"; then
    echo "== $path is already on chain"
    continue
  fi
  echo "== uploading $path"
  tx addpkg -pkgdir "$ROOT/gno/$dir" -pkgpath "$path" \
    -gas-fee 300000ugnot -gas-wanted 300000000
done

echo "== done"
query vm/qeval "gno.land/r/$NAME/undercup.LobbyJSON()" | head -3
