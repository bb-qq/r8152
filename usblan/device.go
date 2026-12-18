package main

import (
	"context"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const base = "/sys/class/net/"
const tool = "/usr/bin/ethtool"
const ip = "/usr/sbin/ip"
const ovs = "/usr/bin/ovs-vsctl"

type settings map[string]string
type device struct {
	Name, Bridge, USB, USBID, Product, Index, Factory string
	Persistent                                        bool
}
type status struct {
	Temperature                                                                                                             *int     `json:",omitempty"`
	Devices                                                                                                                 []device `json:",omitempty"`
	Supported, SupportedEEE                                                                                                 map[string]uint64
	SupportedWOL                                                                                                            string
	Traffic                                                                                                                 []trafficSample `json:",omitempty"`
	Device                                                                                                                  device
	StatsTime                                                                                                               int64
	Factory, Address, BridgeMAC, Speed, Duplex, Partner, Advertised, Driver, Bus, USBRate, Power, EEE, Link, Pause, Gateway string
	Current, Saved, Stats, Details                                                                                          settings
	Pending                                                                                                                 int64
	Notice                                                                                                                  string
}

func run(program string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, program, args...)
	cmd.Env = []string{"PATH=/usr/syno/bin:/usr/syno/sbin:/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL=C"}
	out, err := cmd.CombinedOutput()
	message := strings.TrimSpace(string(out))
	if err != nil {
		return "", fmt.Errorf("%s %s — %w %s", filepath.Base(program), strings.Join(args, " "), err, message)
	}
	return message, nil
}

func read(path string) string { b, _ := os.ReadFile(path); return strings.TrimSpace(string(b)) }
func field(raw, key string) string {
	for _, line := range strings.Split(raw, "\n") {
		k, v, ok := strings.Cut(strings.TrimSpace(line), ":")
		if ok && k == key {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func modes(raw, key string) string {
	_, rest, ok := strings.Cut(raw, key+":")
	if !ok {
		return ""
	}
	var names []string
	for _, mode := range strings.Fields(rest) {
		if strings.Contains(mode, "base") {
			names = append(names, mode)
			continue
		}
		break
	}
	return strings.Join(names, " ")
}

const driverPath = "/sys/bus/usb/drivers/r8152/"

var interfaceName = regexp.MustCompile(`^[a-zA-Z0-9_][a-zA-Z0-9_-]*$`)

func (d device) networkPort() string {
	if d.Bridge != "" {
		return d.Bridge
	}
	return d.Name
}

func ports() []device {
	paths, _ := filepath.Glob(driverPath + "*/net/*")
	var devices []device
	ovsEnabled := read("/usr/syno/etc/synoovs/ovs_reg.conf") != ""
	for _, path := range paths {
		name := filepath.Base(path)
		index := read(path + "/ifindex")
		if index == "" || !interfaceName.MatchString(name) || index != read(base+name+"/ifindex") {
			continue
		}
		d := device{Name: name, Index: index}
		if ovsEnabled {
			d.Bridge = "ovs_" + name
		}
		devices = append(devices, d)
	}
	return devices
}

func (d device) present() bool {
	driver, err := filepath.EvalSymlinks(base + d.Name + "/device/driver")
	return err == nil && driver == filepath.Clean(driverPath) && read(base+d.Name+"/ifindex") == d.Index
}

func identify(devices []device) {
	counts := make(map[string]int)
	for i := range devices {
		d := &devices[i]
		path, err := filepath.EvalSymlinks(base + d.Name + "/device")
		if err != nil {
			continue
		}
		d.USB = filepath.Dir(path)
		d.USBID = read(d.USB+"/idVendor") + ":" + read(d.USB+"/idProduct")
		d.Product = read(d.USB + "/product")
		if d.Product == "" {
			d.Product = "USB LAN " + d.USBID
		}
		addr, err := run(tool, "-P", d.Name)
		mac := strings.ToLower(field(addr, "Permanent address"))
		if err == nil && allowed("mac", mac) {
			d.Factory = mac
			counts[mac]++
		}
	}
	for i := range devices {
		devices[i].Persistent = counts[devices[i].Factory] == 1
	}
}

var features = []string{"rx-checksumming", "tx-checksum-ipv4", "tx-checksum-ipv6", "tx-scatter-gather", "tx-scatter-gather-fraglist", "tx-tcp-segmentation", "tx-tcp6-segmentation", "generic-segmentation-offload", "generic-receive-offload", "rx-vlan-offload", "tx-vlan-offload", "tx-nocache-copy"}
var modeBits = map[string]uint64{
	"10baseT/Half": 1, "10baseT/Full": 2, "100baseT/Half": 4, "100baseT/Full": 8,
	"1000baseT/Half": 16, "1000baseT/Full": 32, "10000baseT/Full": 4096,
	"2500baseX/Full": 32768, "2500baseT/Full": 1 << 47, "5000baseT/Full": 1 << 48,
}

func linkModes(names string) map[string]uint64 {
	result := make(map[string]uint64)
	for _, name := range strings.Fields(names) {
		if bit := modeBits[name]; bit != 0 {
			result[name] = bit
		}
	}
	return result
}

func modeMask(supported map[string]uint64) uint64 {
	var mask uint64
	for _, bit := range supported {
		mask |= bit
	}
	return mask
}

func (d device) temperature() *int {
	port := base + d.Name
	if read(port+"/device/../power/runtime_status") == "suspended" {
		return nil
	}
	parts := strings.Fields(read(port + "/rtl_adv/temperature"))
	if len(parts) < 2 || (parts[1] != "℃" && parts[1] != "°C") {
		return nil
	}
	celsius, err := strconv.Atoi(parts[0])
	if err != nil {
		return nil
	}
	return &celsius
}

type trafficSample struct {
	Temperature *int `json:",omitempty"`
	Time        int64
	RX, TX      uint64
}

type trafficHistory struct {
	mu     sync.Mutex
	points map[string][]trafficSample
}

func (h *trafficHistory) collect(ctx context.Context) {
	ticker := time.NewTicker(500 * time.Millisecond)
	defer ticker.Stop()
	var current map[string][]trafficSample
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		next := make(map[string][]trafficSample)
		for _, d := range ports() {
			path := base + d.Name + "/statistics/"
			rx, rxErr := strconv.ParseUint(read(path+"rx_bytes"), 10, 64)
			tx, txErr := strconv.ParseUint(read(path+"tx_bytes"), 10, 64)
			temperature := d.temperature()
			points := current[d.Index]
			if rxErr == nil && txErr == nil && read(base+d.Name+"/ifindex") == d.Index {
				points = record(points, trafficSample{Time: time.Now().UnixMilli(), RX: rx, TX: tx, Temperature: temperature})
			}
			next[d.Index] = points
		}
		current = next
		h.mu.Lock()
		h.points = next
		h.mu.Unlock()
	}
}

func record(points []trafficSample, point trafficSample) []trafficSample {
	if len(points) > 0 {
		last := points[len(points)-1]
		if point.Time <= last.Time || point.RX < last.RX || point.TX < last.TX {
			points = nil
		}
	}
	points = append(points, point)
	for len(points) > 2 && point.Time-points[1].Time >= time.Minute.Milliseconds() {
		points = points[1:]
	}
	return points
}

func (h *trafficHistory) snapshot(d device) []trafficSample {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]trafficSample(nil), h.points[d.Index]...)
}

func (d device) statistics() status {
	s := status{Device: d, Stats: settings{}, Details: settings{}}
	raw, err := run(tool, "-S", d.Name)
	if err != nil {
		s.Details["-S"] = err.Error()
	} else {
		s.Details["-S"] = raw
		for _, line := range strings.Split(raw, "\n") {
			k, v, ok := strings.Cut(line, ":")
			if ok && v != "" {
				s.Stats[strings.TrimSpace(k)] = strings.TrimSpace(v)
			}
		}
	}
	s.Temperature = d.temperature()
	s.StatsTime = time.Now().UnixMilli()
	for _, key := range []string{"rx_bytes", "tx_bytes", "rx_dropped", "tx_dropped", "rx_crc_errors", "rx_packets", "tx_packets", "rx_errors", "tx_errors"} {
		s.Stats[key] = read(base + d.Name + "/statistics/" + key)
	}
	return s
}

func (d device) info() (status, error) {
	if d.USB == "" || !d.present() {
		return status{}, fmt.Errorf("A different network port is selected.")
	}
	s := d.statistics()
	s.Factory = d.Factory
	s.Current = settings{}
	n := d.Name
	current := s.Current
	for _, arg := range []string{"", "-i", "--show-eee", "-a", "-k", "-g", "-c"} {
		args := []string{n}
		if arg != "" {
			args = []string{arg, n}
		}
		raw, err := run(tool, args...)
		if err != nil {
			if arg == "" {
				return s, err
			}
			s.Details[arg] = err.Error()
			continue
		}
		s.Details[arg] = raw
		switch arg {
		case "":
			s.Link = field(raw, "Link detected")
			s.Speed = field(raw, "Speed")
			s.Duplex = field(raw, "Duplex")
			s.Partner = modes(raw, "Link partner advertised link modes")
			s.Advertised = modes(raw, "Advertised link modes")
			s.Supported = linkModes(modes(raw, "Supported link modes"))
			if field(raw, "Auto-negotiation") == "on" {
				if mask := modeMask(linkModes(s.Advertised)); mask > 0 {
					current["mode"] = strconv.FormatUint(mask, 10)
				}
			} else {
				current["mode"] = strings.TrimSuffix(s.Speed, "Mb/s") + strings.ToLower(s.Duplex)
			}
			s.SupportedWOL = field(raw, "Supports Wake-on")
			current["wol"] = field(raw, "Wake-on")
			if first := strings.Fields(field(raw, "Current message level")); len(first) > 0 {
				if level, e := strconv.ParseUint(first[0], 0, 32); e == nil {
					current["debug"] = strconv.FormatUint(level, 10)
				}
			}
		case "-i":
			s.Driver = field(raw, "version")
			s.Bus = field(raw, "bus-info")
		case "-a":
			current["rxPause"] = field(raw, "RX")
			current["txPause"] = field(raw, "TX")
			s.Pause = field(raw, "RX negotiated") + " / " + field(raw, "TX negotiated")
		case "-g":
			_, ring, _ := strings.Cut(raw, "Current hardware settings:")
			current["ring"] = field(ring, "RX")
		case "-c":
			current["delay"] = field(raw, "rx-usecs")
		case "--show-eee":
			s.EEE = field(raw, "EEE status")
			s.SupportedEEE = linkModes(modes(raw, "Supported EEE link modes"))
			if strings.HasPrefix(s.EEE, "enabled") {
				current["eee"] = "on"
			} else if strings.HasPrefix(s.EEE, "disabled") {
				current["eee"] = "off"
			}
			if mask := modeMask(linkModes(modes(raw, "Advertised EEE link modes"))); mask > 0 {
				current["eeeAdv"] = strconv.FormatUint(mask, 10)
			}
		case "-k":
			for _, key := range features {
				flag := field(raw, key)
				if flag == "on" || flag == "off" {
					current[key] = flag
				}
			}
		}
	}
	current["mac"] = read(base + n + "/address")
	current["mtu"] = read(base + n + "/mtu")
	current["queue"] = read(base + n + "/tx_queue_len")
	if d.Bridge != "" {
		s.BridgeMAC = read(base + d.Bridge + "/address")
	}
	s.USBRate = read(d.USB + "/speed")
	s.Power = read(d.USB + "/power/runtime_status")
	for _, key := range []string{"control", "autosuspend_delay_ms", "wakeup"} {
		current[key] = read(d.USB + "/power/" + key)
	}
	addr, _ := run(ip, "-o", "-4", "addr", "show", "dev", d.networkPort())
	if parts := strings.Fields(addr); len(parts) >= 4 {
		s.Address = parts[3]
	}
	routes, _ := run(ip, "route", "show", "dev", d.networkPort())
	for _, route := range strings.Split(routes, "\n") {
		if strings.HasPrefix(route, "default ") {
			s.Gateway = route
		}
	}
	for key, v := range current {
		if !allowed(key, v) {
			delete(current, key)
		}
	}
	if !d.present() {
		return s, fmt.Errorf("A different network port is selected.")
	}
	return s, nil
}

func inRange(raw string, min, max int) bool {
	n, err := strconv.Atoi(raw)
	return err == nil && n >= min && n <= max && raw == strconv.Itoa(n)
}

func allowed(key, v string) bool {
	switch key {
	case "mac":
		a, err := net.ParseMAC(v)
		return err == nil && len(a) == 6 && a.String() == v && a[0]&1 == 0 && v != "00:00:00:00:00:00"
	case "mode":
		switch v {
		case "10half", "10full", "100half", "100full":
			return true
		}
		mask, err := strconv.ParseUint(v, 10, 64)
		return err == nil && mask > 0 && mask&^modeMask(modeBits) == 0
	case "wol":
		return regexp.MustCompile("^(d|p?u?m?b?g?)$").MatchString(v) && v != ""
	case "control":
		return v == "auto" || v == "on"
	case "wakeup":
		return v == "enabled" || v == "disabled"
	case "autosuspend_delay_ms":
		return v == "-1000" || v == "-1" || inRange(v, 0, 3600000)
	case "ring":
		return inRange(v, 10, 4096)
	case "delay":
		return inRange(v, 0, 524)
	case "mtu":
		return inRange(v, 1280, 9000)
	case "queue":
		return inRange(v, 1, 100000)
	case "debug":
		return inRange(v, 0, 65535)
	case "eeeAdv":
		mask, err := strconv.ParseUint(v, 10, 64)
		return err == nil && mask > 0 && mask&^modeMask(modeBits) == 0
	case "rxPause", "txPause", "eee":
		return v == "off" || v == "on"
	}
	for _, name := range features {
		if key == name {
			return v == "off" || v == "on"
		}
	}
	return false
}

func validate(key string, options ...string) error {
	for _, option := range options {
		if allowed(key, option) {
			continue
		}
		return fmt.Errorf("Invalid value for %s.", key)
	}
	return nil
}
