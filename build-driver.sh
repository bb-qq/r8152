#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
output=${1:?Укажите каталог для r8152.ko}
mkdir -p "$output"
output=$(cd "$output" && pwd)
image=local/r8152-r1000-dsm74:build

if ! docker image inspect "$image" >/dev/null 2>&1; then
    sdk=$(mktemp -d)
    trap 'rm -r "$sdk"' EXIT
    fetch() {
        local file=${1##*/}
        if [ -n "${SYNO_TOOLKIT_DIR:-}" ]; then
            cp "$SYNO_TOOLKIT_DIR/$file" "$sdk/$file"
        else
            curl -fsSL --retry 3 "https://global.synologydownload.com/download/ToolChain/toolkit/7.4/$1" -o "$sdk/$file"
        fi
        printf '%s  %s\n' "$2" "$sdk/$file" | shasum -a 256 -c -
    }
    fetch base/base_env-7.4.txz 42a846c8e2465f0db194f1ed174efbefea95b154b5b23e6ed292174df3adb7f0
    fetch r1000/ds.r1000-7.4.env.txz 9f197012ca1329b712d5fed78225b8d65c9d223952879c86eb6d1333f54580e4
    fetch r1000/ds.r1000-7.4.dev.txz 5728ecb778c529de2e7406ab8cb63981b55ca080d19364801c9e88cf9a5eed4b
    docker build --platform linux/amd64 -t "$image" -f - "$sdk" <<'DOCKER'
FROM scratch
ADD base_env-7.4.txz /
ADD ds.r1000-7.4.env.txz /
ADD ds.r1000-7.4.dev.txz /
CMD ["/bin/bash"]
DOCKER
fi

docker run -i --rm --network none --platform linux/amd64 \
    -v "$PWD:/src:ro" -v "$output:/out" "$image" /bin/bash -es <<'BUILD'
mkdir -p /source/r8152
cd //source/r8152
cp /src/Makefile /src/*.c /src/*.h .
export ARCH=x86_64
export CROSS_COMPILE=/usr/local/x86_64-pc-linux-gnu/bin/x86_64-pc-linux-gnu-
export KSRC=/usr/local/x86_64-pc-linux-gnu/x86_64-pc-linux-gnu/sys-root/usr/lib/modules/DSM-7.4/build
[ "$(cat "$KSRC/include/config/kernel.release")" = 4.4.302+ ]
make modules
install -m 644 r8152.ko /out/r8152.ko
BUILD
