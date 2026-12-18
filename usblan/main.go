package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"maps"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"slices"
	"strings"
	"syscall"
	"time"
)

const socket = "/run/usblan/control.sock"
const configDir = "/usr/local/etc/usblan/"

type request struct {
	History bool
	Action  string
	Changes settings
	Port    string
	Index   string
}
type reply struct {
	State *status
	Error string
}
type controller struct {
	device                device
	saved, undo, proposed settings
	until                 time.Time
	notice, lastPort      string
}

func (d device) profilePath() string {
	return configDir + "profile-" + strings.ReplaceAll(d.Factory, ":", "") + ".json"
}

func loadProfile(config string) (settings, error) {
	p := settings{}
	raw, err := os.ReadFile(config)
	if errors.Is(err, os.ErrNotExist) {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(raw, &p); err != nil || p == nil {
		return nil, errors.New("ошибка чтения профиля")
	}
	for k, v := range p {
		if err := validate(k, v); err != nil {
			return nil, fmt.Errorf("ошибка профиля (%s)", k)
		}
	}
	return p, nil
}

func (c *controller) save(p settings) error {
	if !c.device.Persistent {
		c.saved = p
		return nil
	}
	config := c.device.profilePath()
	raw, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		return err
	}
	if err = os.WriteFile(config+".new", raw, 0600); err != nil {
		return err
	}
	if err = os.Rename(config+".new", config); err != nil {
		return err
	}
	c.saved = p
	return nil
}

func (c *controller) rollback() error {
	if c.undo == nil {
		return nil
	}
	undo := c.undo
	c.undo = nil
	c.proposed = nil
	c.until = time.Time{}
	d := c.device
	var err error
	if !d.present() {
		err = errors.New("выбран другой сетевой порт")
	} else {
		var s status
		s, err = d.info()
		if err == nil {
			// The driver may temporarily hide the original mode when the link goes down.
			for key, previous := range undo {
				if err := validate(key, s.Current[key]); err != nil {
					s.Current[key] = previous
				}
			}
			err = d.apply(undo, s)
		}
	}
	if err != nil {
		c.notice = "Не удалось полностью отменить изменения. " + err.Error()
		log.Print(c.notice)
		return err
	}
	c.notice = "Восстановлены предыдущие параметры."
	return nil
}

func (r request) device(devices []device) (device, error) {
	for _, d := range devices {
		if r.Port != "" && r.Port != d.Name && r.Port != d.Bridge {
			continue
		}
		if r.Index != "" && d.Index != r.Index {
			continue
		}
		if d.present() {
			return d, nil
		}
	}
	if r.Port != "" {
		return device{}, errors.New("выбран другой сетевой порт")
	}
	return device{}, errors.New("адаптер r8152 не найден. Проверьте подключение USB и драйвер")
}

type manager struct {
	devices     []device
	controllers map[string]*controller
	traffic     trafficHistory
}

func (m *manager) sync() {
	connected := ports()
	if slices.EqualFunc(connected, m.devices, func(a, b device) bool {
		return a.Index == b.Index && a.Name == b.Name && b.USB != "" && b.Factory != ""
	}) {
		return
	}
	identify(connected)
	active := make(map[string]*controller)
	for _, d := range connected {
		c := m.controllers[d.Index]
		if c == nil || c.device != d {
			if c != nil && c.undo != nil {
				_ = c.rollback()
			}
			c = &controller{device: d, saved: settings{}}
			if d.Persistent {
				saved, err := loadProfile(d.profilePath())
				if err != nil {
					c.notice = err.Error()
				} else {
					c.saved = saved
				}
			}
		}
		active[d.Index] = c
	}
	m.controllers = active
	m.devices = connected
}

func (m *manager) handle(r request) (*status, error) {
	m.sync()
	d, err := r.device(m.devices)
	if err != nil {
		return nil, err
	}
	if r.Action == "stats" {
		snapshot := d.statistics()
		snapshot.Traffic = m.traffic.snapshot(d)
		return &snapshot, nil
	}
	if r.Action != "status" && (r.Port == "" || r.Index == "") {
		return nil, errors.New("выбран другой сетевой порт")
	}
	s, err := m.controllers[d.Index].handle(r)
	if err != nil {
		return nil, err
	}
	s.Devices = m.devices
	return s, nil
}

func (c *controller) handle(r request) (*status, error) {
	if c.undo != nil && time.Now().After(c.until) {
		if err := c.rollback(); err != nil {
			return nil, err
		}
	}
	d := c.device
	s, err := d.info()
	if err != nil {
		return nil, err
	}
	switch r.Action {
	case "status":
	case "apply":
		if c.undo != nil || len(r.Changes) == 0 {
			return nil, errors.New("нет изменений или предыдущая операция не подтверждена")
		}
		undo := settings{}
		for k, v := range r.Changes {
			if !s.supports(k, v) {
				return nil, fmt.Errorf("проверьте параметр %s", k)
			}
			undo[k] = s.Current[k]
		}
		c.notice = ""
		c.undo = undo
		c.proposed = maps.Clone(c.saved)
		maps.Copy(c.proposed, r.Changes)
		if c.proposed["mac"] == d.Factory {
			delete(c.proposed, "mac")
		}
		if err = d.apply(r.Changes, s); err != nil {
			return nil, errors.Join(err, c.rollback())
		}
		c.until = time.Now().Add(90 * time.Second)
		s, err = d.info()
		if err != nil {
			return nil, errors.Join(err, c.rollback())
		}
	case "confirm":
		if c.undo == nil || time.Now().After(c.until) {
			return nil, errors.New("время подтверждения истекло")
		}
		for key := range c.undo {
			if s.Current[key] != c.proposed[key] && (key != "mac" || s.Current[key] != d.Factory || c.proposed[key] != "") {
				return nil, fmt.Errorf("драйвер не подтвердил значение %s. Отмените изменения", key)
			}
		}
		if err = c.save(c.proposed); err != nil {
			return nil, err
		}
		c.undo = nil
		c.proposed = nil
		c.until = time.Time{}
		c.notice = "Профиль сохранён."
		if !d.Persistent {
			c.notice = "Настройки действуют до отключения адаптера."
		}
	case "rollback":
		if err = c.rollback(); err != nil {
			return nil, err
		}
		s, err = d.info()
		if err != nil {
			return nil, err
		}
	case "forget":
		if c.undo != nil {
			return nil, errors.New("сначала завершите применение")
		}
		if err = c.save(settings{}); err != nil {
			return nil, err
		}
		c.notice = "Профиль удалён. Текущие параметры остались без изменений."
	default:
		return nil, errors.New("неизвестная операция")
	}
	s.Saved = c.saved
	s.Notice = c.notice
	if c.undo != nil {
		s.Pending = max(1, int64(time.Until(c.until).Seconds()))
	}
	return &s, nil
}

func (c *controller) refresh() {
	if c.undo != nil {
		if time.Now().After(c.until) {
			_ = c.rollback()
		}
		return
	}
	if len(c.saved) == 0 {
		return
	}
	// Reconnecting the adapter or recreating the bridge changes the interface index.
	d := c.device
	key := d.Index + "/" + read(base+d.Bridge+"/ifindex")
	if c.lastPort == key || !d.present() || d.checkBridge() != nil {
		return
	}
	s, err := d.info()
	if err != nil {
		return
	}
	changes := settings{}
	for k, v := range c.saved {
		if s.Current[k] != v || (k == "mac" && s.BridgeMAC != v) {
			changes[k] = v
		}
	}
	c.lastPort = key
	if err = d.apply(changes, s); err != nil {
		c.notice = "Профиль применён не полностью. " + err.Error()
		log.Print(c.notice)
	} else {
		c.notice = ""
	}
}

func (m *manager) serve(conn net.Conn) {
	defer func() { _ = conn.Close() }()
	_ = conn.SetDeadline(time.Now().Add(45 * time.Second))
	var r request
	if err := json.NewDecoder(io.LimitReader(conn, 8192)).Decode(&r); err != nil {
		return
	}
	s, err := m.handle(r)
	response := reply{State: s}
	if err != nil {
		response.Error = "Ошибка — " + err.Error()
	}
	_ = json.NewEncoder(conn).Encode(response)
}

func daemon() error {
	var m manager
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	defer func() {
		for _, c := range m.controllers {
			_ = c.rollback()
		}
	}()
	_ = os.Remove(socket)
	l, err := net.ListenUnix("unix", &net.UnixAddr{Name: socket, Net: "unix"})
	if err != nil {
		return err
	}
	defer func() { _ = l.Close() }()
	if err = os.Chmod(socket, 0660); err != nil {
		return err
	}
	go m.traffic.collect(ctx)
	for ctx.Err() == nil {
		m.sync()
		for _, c := range m.controllers {
			c.refresh()
		}
		_ = l.SetDeadline(time.Now().Add(2 * time.Second))
		conn, err := l.Accept()
		if err == nil {
			m.serve(conn)
		} else if errors.Is(err, os.ErrDeadlineExceeded) {
			continue
		} else {
			return err
		}
	}
	return nil
}

func authenticate() error {
	if os.Getenv("HTTP_COOKIE") == "" {
		return errors.New("требуются права администратора DSM")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	raw, err := exec.CommandContext(ctx, "/usr/syno/synoman/webman/modules/authenticate.cgi").Output()
	user := strings.TrimSpace(string(raw))
	if err != nil || user == "" || strings.ContainsAny(user, "\r\n") {
		return errors.New("требуются права администратора DSM")
	}
	groups, err := run("/usr/bin/id", "-G", "--", user)
	if err != nil {
		return errors.New("требуются права администратора DSM")
	}
	for _, gid := range strings.Fields(groups) {
		if gid == "101" {
			return nil
		}
	}
	return errors.New("требуются права администратора DSM")
}

func gateway() reply {
	if os.Getenv("REQUEST_METHOD") != "POST" || os.Getenv("HTTP_X_USB_LAN") != "1" || os.Getenv("CONTENT_TYPE") != "application/json" || authenticate() != nil {
		return reply{Error: "Нужен вход в DSM с правами администратора. Обновите страницу DSM."}
	}
	var r request
	if err := json.NewDecoder(io.LimitReader(os.Stdin, 8192)).Decode(&r); err != nil {
		return reply{Error: "Проверьте формат настроек"}
	}
	// The package user can read counters without blocking the service command queue.
	if r.Action == "stats" && !r.History {
		d, err := r.device(ports())
		if err != nil {
			return reply{Error: err.Error()}
		}
		s := d.statistics()
		return reply{State: &s}
	}
	conn, err := net.DialTimeout("unix", socket, 3*time.Second)
	if err != nil {
		return reply{Error: "Служба USB LAN недоступна. После установки или обновления выполните sudo /var/packages/USBLan/scripts/activate через SSH."}
	}
	defer func() { _ = conn.Close() }()
	_ = conn.SetDeadline(time.Now().Add(50 * time.Second))
	var response reply
	if json.NewEncoder(conn).Encode(r) != nil || json.NewDecoder(conn).Decode(&response) != nil {
		return reply{Error: "Нет ответа от службы USB LAN"}
	}
	return response
}

func main() {
	if os.Getenv("REQUEST_METHOD") != "" {
		fmt.Print("Content-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n")
		_ = json.NewEncoder(os.Stdout).Encode(gateway())
		return
	}
	if os.Geteuid() != 0 || len(os.Args) < 2 {
		return
	}
	switch os.Args[1] {
	case "serve":
		if err := daemon(); err != nil {
			log.Fatal(err)
		}
	case "before":
		// This rule runs before 51-usb-r8152-net.rules and the DHCP request.
		if len(os.Args) != 3 {
			return
		}
		if _, err := os.Stat("/var/packages/USBLan/enabled"); err != nil {
			return
		}
		devices := ports()
		identify(devices)
		d, err := (request{Port: os.Args[2]}).device(devices)
		if err != nil || !d.Persistent {
			return
		}
		p, err := loadProfile(d.profilePath())
		if err == nil && p["mac"] != "" {
			if err = d.setMAC(p["mac"], true); err != nil {
				log.Print(err)
			}
		}
	case "migrate":
		if err := migrateProfile(); err != nil {
			log.Fatal(err)
		}
	case "info":
		s, err := new(manager).handle(request{Action: "status"})
		if err != nil {
			log.Fatal(err)
		}
		_ = json.NewEncoder(os.Stdout).Encode(s)
	}
}

func migrateProfile() error {
	var previous status
	if err := json.NewDecoder(os.Stdin).Decode(&previous); err != nil {
		return err
	}
	if previous.Device.Index != "" || previous.Device.Name == "" {
		return nil
	}
	devices := ports()
	identify(devices)
	d, err := (request{Port: previous.Device.Name}).device(devices)
	if err != nil || !d.Persistent || d.Factory != previous.Factory {
		return errors.New("не удалось определить владельца прежнего профиля")
	}
	legacy := configDir + "profile.json"
	if _, err = loadProfile(legacy); err != nil {
		return err
	}
	if _, err = os.Stat(d.profilePath()); err == nil {
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err = os.Link(legacy, legacy+".legacy"); err != nil && !errors.Is(err, os.ErrExist) {
		return err
	}
	return os.Rename(legacy, d.profilePath())
}
