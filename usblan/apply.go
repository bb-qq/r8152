package main

import (
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func (d device) checkBridge() error {
	bridge, err := run(ovs, "port-to-br", d.Name)
	if err != nil || bridge != d.Bridge {
		return errors.New("порт не подключён к ожидаемому мосту Open vSwitch")
	}
	ports, err := run(ovs, "list-ports", bridge)
	if err != nil || ports != d.Name {
		return errors.New("у моста есть другие порты. Изменения заблокированы")
	}
	return nil
}

func (d device) setMAC(mac string, early bool) error {
	if err := validate("mac", mac); err != nil || !d.Persistent || !d.present() {
		return errors.New("недопустимый MAC")
	}
	all, _ := filepath.Glob(base + "*/address")
	for _, p := range all {
		name := filepath.Base(filepath.Dir(p))
		if name != d.Name && name != d.Bridge && read(p) == mac {
			return fmt.Errorf("MAC уже используется интерфейсом %s", name)
		}
	}
	physical := read(base + d.Name + "/address")

	owned := false
	if early {
		if physical == mac {
			return nil
		}
	} else {
		if physical == mac && read(base+d.Bridge+"/address") == mac {
			return nil
		}
		if err := d.checkBridge(); err != nil {
			return err
		}
		pinned, err := run(ovs, "get", "bridge", d.Bridge, "other_config")
		if err != nil {
			return err
		}
		if strings.Contains(pinned, "hwaddr") {
			marker, e := run(ovs, "get", "bridge", d.Bridge, "external_ids:usblan")
			if e == nil && strings.Trim(marker, "\"") == d.Factory {
				owned = true
			} else {
				return errors.New("у моста задан собственный MAC. Управление адресом отключено")
			}
		}
	}
	if physical != mac {
		flags, err := strconv.ParseUint(read(base+d.Name+"/flags"), 0, 32)
		if err != nil {
			return err
		}
		up := flags&1 != 0
		if up {
			if _, err = run(ip, "link", "set", "dev", d.Name, "down"); err != nil {
				return err
			}
		}
		_, err = run(ip, "link", "set", "dev", d.Name, "address", mac)
		if up {
			_, upErr := run(ip, "link", "set", "dev", d.Name, "up")
			err = errors.Join(err, upErr)
		}
		if err != nil || early {
			return err
		}
	}
	// Only remove our own MAC override when restoring the factory address.
	if owned && mac == d.Factory {
		if _, err := run(ovs, "remove", "bridge", d.Bridge, "other_config", "hwaddr", "--", "remove", "bridge", d.Bridge, "external_ids", "usblan"); err != nil {
			return err
		}
	}
	// Give OVS one second to select an address unless it is already pinned.
	pinAfter := 10
	if owned {
		pinAfter = 0
	}
	for i := range 40 {
		if i == pinAfter && mac != d.Factory && (owned || read(base+d.Bridge+"/address") != mac) {
			if _, err := run(ovs, "set", "bridge", d.Bridge, "other_config:hwaddr="+mac, "external_ids:usblan="+d.Factory); err != nil {
				return err
			}
		}
		if read(base+d.Bridge+"/address") == mac {
			cfg := read("/etc/sysconfig/network-scripts/ifcfg-" + d.Bridge)
			if strings.Contains(strings.ToLower(strings.ReplaceAll(cfg, "\"", "")), "bootproto=dhcp") {
				_, err := run("/usr/bin/systemctl", "restart", "dhclient@"+d.Bridge+".service")
				return err
			}
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return errors.New("мост Open vSwitch не принял новый MAC")
}

func (s status) supports(key, option string) bool {
	if validate(key, option, s.Current[key]) != nil {
		return false
	}
	switch key {
	case "mac":
		return s.Device.Persistent
	case "mode", "eeeAdv":
		modes := s.Supported
		if key == "eeeAdv" {
			modes = s.SupportedEEE
		}
		if mask, err := strconv.Atoi(option); err == nil {
			return mask&^modeMask(modes) == 0
		}
		for name := range modes {
			if strings.ToLower(strings.Replace(name, "baseT/", "", 1)) == option {
				return true
			}
		}
		return false
	case "wol":
		for _, flag := range option {
			if flag != 'd' && !strings.ContainsRune(s.SupportedWOL, flag) {
				return false
			}
		}
	}
	return true
}

func (d device) apply(changes settings, s status) error {
	current := s.Current
	if len(changes) == 0 {
		return nil
	}
	if err := d.checkBridge(); err != nil {
		return err
	}
	if !d.present() {
		return errors.New("выбран другой сетевой порт")
	}
	effective := maps.Clone(current)
	for key, v := range changes {
		if !s.supports(key, v) {
			return fmt.Errorf("недоступный параметр или значение (%s)", key)
		}
		effective[key] = v
	}
	if effective["control"] == "auto" && (changes["control"] != "" || changes["autosuspend_delay_ms"] != "") && strings.HasPrefix(effective["autosuspend_delay_ms"], "-") {
		return errors.New("укажите задержку сна USB")
	}
	if v := changes["mac"]; v != "" {
		if err := d.setMAC(v, false); err != nil {
			return err
		}
	}
	n := d.Name
	if mtu := changes["mtu"]; mtu != "" {
		for _, port := range []string{n, d.Bridge} {
			if _, err := run(ip, "link", "set", "dev", port, "mtu", mtu); err != nil {
				return err
			}
		}
	}
	if q := changes["queue"]; q != "" {
		if _, err := run(ip, "link", "set", "dev", n, "txqueuelen", q); err != nil {
			return err
		}
	}
	var commands [][]string
	add := func(args ...string) { commands = append(commands, args) }
	if mode := changes["mode"]; mode != "" {
		if mask, err := strconv.Atoi(mode); err == nil {
			add("-s", n, "autoneg", "on", "advertise", fmt.Sprintf("0x%x", mask))
		} else {
			add("-s", n, "speed", mode[:len(mode)-4], "duplex", mode[len(mode)-4:], "autoneg", "off")
		}
	}
	if changes["rxPause"] != "" || changes["txPause"] != "" {
		add("-A", n, "rx", effective["rxPause"], "tx", effective["txPause"])
	}
	if changes["eee"] != "" || changes["eeeAdv"] != "" {
		args := []string{"--set-eee", n, "eee", effective["eee"]}
		if mask, err := strconv.Atoi(effective["eeeAdv"]); err == nil {
			args = append(args, "advertise", fmt.Sprintf("0x%x", mask))
		}
		add(args...)
	}
	for _, params := range [][]string{{"wol", "-s", "wol"}, {"ring", "-G", "rx"}, {"delay", "-C", "rx-usecs"}, {"debug", "-s", "msglvl"}} {
		if v := changes[params[0]]; v != "" {
			add(params[1], n, params[2], v)
		}
	}
	flags := []string{"-K", n}
	for _, name := range features {
		if changes[name] != "" {
			flags = append(flags, name, changes[name])
		}
	}
	if len(flags) > 2 {
		add(flags...)
	}
	for _, args := range commands {
		if _, err := run(tool, args...); err != nil {
			return err
		}
	}
	for _, key := range []string{"wakeup", "autosuspend_delay_ms", "control"} {
		if v := changes[key]; v != "" {
			if err := os.WriteFile(d.USB+"/power/"+key, []byte(v+"\n"), 0); err != nil {
				return err
			}
		}
	}
	return nil
}
