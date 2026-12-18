#!/bin/bash
set -eu
export PATH=/usr/syno/bin:/usr/syno/sbin:/usr/sbin:/usr/bin:/sbin:/bin
root=/usr/local/lib/usblan
driver=$root/r8152/scripts/start-stop-status
rules=/usr/lib/udev/rules.d
autosuspend=/sys/module/usbcore/parameters/autosuspend
previous=/run/usblan-autosuspend
names=(49-usblan.rules 50-usb-realtek-net.rules 51-usb-r8152-net.rules)

remove_rules() {
    local name
    for name in "${names[@]}"; do
        if [ "$(readlink "$rules/$name" || true)" = "$root/rules/$name" ]; then
            unlink "$rules/$name"
        fi
    done
    udevadm control --reload-rules
    if [ -f "$previous" ]; then
        if [ "$(cat "$autosuspend")" = -1 ]; then
            cat "$previous" > "$autosuspend"
        fi
        unlink "$previous"
    fi
}

case "$1" in
    start)
        if [ "$(uname -r)" != 4.4.302+ ] || [ -e /var/packages/r8152/INFO ] || [ -d /sys/module/r8152 ]; then
            echo "Неподходящее ядро или драйвер r8152 уже установлен." >&2
            exit 1
        fi
        for name in "${names[@]}"; do
            if [ -e "$rules/$name" ] || [ -L "$rules/$name" ]; then
                if [ "$(readlink "$rules/$name" || true)" != "$root/rules/$name" ]; then
                    echo "Правило уже занято: $name" >&2
                    exit 1
                fi
            fi
        done
        trap remove_rules EXIT
        for name in "${names[@]}"; do
            if [ ! -L "$rules/$name" ]; then
                ln -s "$root/rules/$name" "$rules/$name"
            fi
        done
        if [ ! -r /etc/udev/hwdb.bin ]; then
            udevadm hwdb --update
        fi
        udevadm control --reload-rules
        if [ -w "$autosuspend" ]; then
            cat "$autosuspend" > "$previous"
        fi
        "$driver" start
        trap - EXIT
        ;;
    stop)
        if [ -d /sys/module/r8152 ]; then
            "$driver" stop
            if [ -d /sys/module/r8152 ]; then
                echo "Не удалось выгрузить r8152" >&2
                exit 1
            fi
        fi
        remove_rules
        ;;
    *) exit 2 ;;
esac
