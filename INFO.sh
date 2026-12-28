#!/bin/bash
# Copyright (c) 2000-2017 Synology Inc. All rights reserved.

source /pkgscripts-ng/include/pkg_util.sh

package="r8152"
version="2.22.1-10"
displayname="RTL8152/8153/8156/8157/8159 driver"
maintainer="bb-qq"
arch="$(pkg_get_platform)"
install_type="package"
thirdparty="yes"

[ "$(caller)" != "0 NULL" ] && return 0

source "$(dirname "${BASH_SOURCE[0]}")/SynoBuildConf/usblan"

PRODUCT_VERSION_WITHOUT_MICRO=`echo ${PRODUCT_VERSION} | sed -E 's/^([0-9]+\.[0-9]+).+$/\1/'`
if [ 1 -eq $(echo "${PRODUCT_VERSION_WITHOUT_MICRO} >= 7.0" | bc) ]; then
    os_min_ver="7.0-40000"
    RUN_AS="package"
    INSTRUCTION=' [DSM7 note] If this is the first time you are installing this driver, special steps are required. See the readme for details.'
else
    RUN_AS="root"
fi

cat <<EOS > `dirname $0`/conf/privilege
{
    "defaults": {
        "run-as": "${RUN_AS}"
    }
}
EOS

cat <<EOS > `dirname $0`/SynoBuildConf/depends
[default]
all="${PRODUCT_VERSION}"
EOS

description="Realtek RTL8152/8153/8156/8157/8159 Based USB ethernet driver for $(pkg_get_platform) platforms. ${INSTRUCTION}"

if [ "$build_usblan" = 1 ]; then
    dsmuidir="ui"
    dsmappname="SYNO.SDS.USBLan.Application"
    install_conflict_packages="USBLan"
    displayname="USB LAN (r8152)"
    description="USB LAN driver, adapter settings and live traffic statistics for ${arch}. ${INSTRUCTION}"
fi

pkg_dump_info
