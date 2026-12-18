#!/bin/bash
set -eu
cd "$(dirname "$0")"
toolkit=$(cd ../.. && pwd)
if [ ! -x "$toolkit/pkgscripts-ng/PkgCreate.py" ] || [ "$PWD" != "$toolkit/source/r8152" ]; then
    echo "Place the project in <toolkit>/source/r8152 and install pkgscripts-ng in <toolkit>." >&2
    exit 1
fi
cd "$toolkit/pkgscripts-ng"
exec ./PkgCreate.py "$@" r8152
