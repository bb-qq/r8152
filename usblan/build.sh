#!/bin/bash
set -euo pipefail
export COPYFILE_DISABLE=1
cd "$(dirname "$0")"
stage=$(mktemp -d)
trap 'rm -r "$stage"' EXIT
version=$(sed -n 's/^version="\(.*\)"/\1/p' package/INFO)
driver_version=$(sed -n 's/^version="\(.*\)"/\1/p' ../INFO.sh)
system=$stage/target/system
driver=$system/r8152
mkdir -p "$stage/target/ui/images" "$stage/spk" "$system/rules" "$driver/scripts" ../dist
cp -R package/. "$stage/spk"
cp -R ui/. "$stage/target/ui"
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o "$stage/target/ui/api.cgi" .
sips -s format png lan.svg --out "$stage/icon.png" >/dev/null
for width in 16 24 32 48 64 72 120 128 256; do
    sips -z "$width" "$width" "$stage/icon.png" --out "$stage/target/ui/images/lan_$width.png" >/dev/null
done
cp "$stage/target/ui/images/lan_64.png" "$stage/spk/PACKAGE_ICON.PNG"
cp "$stage/icon.png" "$stage/spk/PACKAGE_ICON_256.PNG"

# Preserve the relative paths expected by the upstream start-stop-status script.
../build-driver.sh "$driver/target/r8152"
printf 'package="r8152"\nversion="%s"\n' "$driver_version" > "$driver/INFO"
cp ../LICENSE "$driver/"
cp ../scripts/start-stop-status "$driver/scripts/"
cp service/*.service service/driver.sh "$system/"
cp service/49-usblan.rules ../50-usb-realtek-net.rules "$system/rules/"
sed 's|/var/packages/r8152/scripts/|/usr/local/lib/usblan/r8152/scripts/|g' \
    ../51-usb-r8152-net.rules > "$system/rules/51-usb-r8152-net.rules"

# The CGI and local service share a binary. The administrator installs the system copy.
(
    cd "$system"
    shasum -a 256 driver.sh *.service r8152/INFO r8152/LICENSE r8152/scripts/start-stop-status \
        r8152/target/r8152/r8152.ko rules/*.rules
    shasum -a 256 ../ui/api.cgi | sed 's|  ../ui/api.cgi$|  usblan|'
) > "$stage/spk/scripts/system.sha256"
tar --no-xattrs -cJf "$stage/spk/package.tgz" -C "$stage/target" ui system
printf 'extractsize="%s"\n' "$(du -sk "$stage/target" | cut -f1)" >> "$stage/spk/INFO"
spk=../dist/USBLan-r1000-${version}_7.4.spk
tar --no-xattrs -cf "$stage/result.spk" -C "$stage/spk" INFO conf scripts package.tgz PACKAGE_ICON.PNG PACKAGE_ICON_256.PNG
mv "$stage/result.spk" "$spk"
shasum -a 256 "$spk"
