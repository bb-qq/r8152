#!/bin/bash
set -eu
cd "$(dirname "$0")"
export CGO_ENABLED=0 GOOS=linux GOARCH="${1:?Missing target architecture}" GOWORK=off
if [ "$GOARCH" = arm ]; then
    export GOARM=7
fi
unset GOROOT
go="${USBLAN_GO:-go}"
if [ -z "${USBLAN_GO:-}" ] && [ -x /usr/local/go/bin/go ]; then
    go=/usr/local/go/bin/go
fi
"$go" build -buildvcs=false -trimpath -ldflags "-s -w" -o "bin/$GOARCH/api.cgi" .
