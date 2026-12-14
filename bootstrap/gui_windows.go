package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

var u32 = syscall.NewLazyDLL("user32.dll")
var k32 = syscall.NewLazyDLL("kernel32.dll")
var g32 = syscall.NewLazyDLL("gdi32.dll")
var sh32 = syscall.NewLazyDLL("shell32.dll")
var ole32 = syscall.NewLazyDLL("ole32.dll")
var comctl = syscall.NewLazyDLL("comctl32.dll")

func nativeArgs(a []any) []uintptr {
	v := make([]uintptr, len(a))
	for i, x := range a {
		switch z := x.(type) {
		case uintptr:
			v[i] = z
		case int:
			v[i] = uintptr(z)
		case uint32:
			v[i] = uintptr(z)
		case unsafe.Pointer:
			v[i] = uintptr(z)
		case *uint16:
			v[i] = uintptr(unsafe.Pointer(z))
		default:
			panic(fmt.Sprintf("unsupported native argument %T", x))
		}
	}
	return v
}
func call(d *syscall.LazyDLL, n string, a ...any) uintptr {
	r, _, _ := d.NewProc(n).Call(nativeArgs(a)...)
	runtime.KeepAlive(a)
	return r
}
func wide(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(strings.ReplaceAll(s, "\x00", "�"))
	return p
}
func txt(h uintptr, s string) { call(u32, "SetWindowTextW", h, wide(s)) }
func readText(h uintptr) string {
	n := call(u32, "GetWindowTextLengthW", h)
	if n > 32767 {
		return ""
	}
	b := make([]uint16, n+1)
	call(u32, "GetWindowTextW", h, unsafe.Pointer(&b[0]), n+1)
	return syscall.UTF16ToString(b)
}
func enable(h uintptr, b bool) {
	v := uintptr(0)
	if b {
		v = 1
	}
	call(u32, "EnableWindow", h, v)
}
func message(h uintptr, s string, kind uintptr) uintptr {
	return call(u32, "MessageBoxW", h, wide(s), wide("ANIKAI Setup"), kind)
}
func showGUIError(s string) { message(0, s, 16) }

type winClass struct {
	size, style                                               uint32
	proc                                                      uintptr
	clsExtra, wndExtra                                        int32
	instance, icon, cursor, background, menu, name, smallIcon uintptr
}
type winMsg struct {
	hwnd    uintptr
	msg     uint32
	w, l    uintptr
	time    uint32
	x, y    int32
	private uint32
}
type browseInfo struct {
	owner, root, display, title uintptr
	flags                       uint32
	callback, param             uintptr
	image                       int32
}
type guid struct {
	a    uint32
	b, c uint16
	d    [8]byte
}
type wizard struct {
	hwnd, instance, font, folder, final, status, progress, log, shortcuts, run, install, repair, launch, browse, portable, close, logs uintptr
	root, previous, chosen, mode, logFile                                                                                              string
	worker                                                                                                                             *exec.Cmd
	done                                                                                                                               chan error
	scale                                                                                                                              int
	lastLog                                                                                                                            string
}

var ui *wizard

const (
	idPath      = 101
	idBrowse    = 102
	idInstall   = 103
	idRepair    = 104
	idLaunch    = 105
	idPortable  = 106
	idClose     = 107
	idLogs      = 108
	idShortcuts = 109
	idRun       = 110
)

func (w *wizard) px(n int) uintptr { return uintptr(n * w.scale / 96) }
func (w *wizard) control(class, title string, id int, style, ex uintptr, x, y, width, height int) uintptr {
	h := call(u32, "CreateWindowExW", ex, wide(class), wide(title), style|0x50000000, w.px(x), w.px(y), w.px(width), w.px(height), w.hwnd, uintptr(id), w.instance, 0)
	if h != 0 {
		call(u32, "SendMessageW", h, 0x30, w.font, 1)
	}
	return h
}
func (w *wizard) path() (string, error) { return validateParent(strings.TrimSpace(readText(w.folder))) }
func (w *wizard) updatePath() {
	p, e := w.path()
	if e != nil {
		txt(w.final, "Введите полный путь, например D:\\Games\\ANIKAI")
	} else {
		txt(w.final, "Итоговая папка: "+filepath.Join(p, version))
	}
}

var browseCallback = syscall.NewCallback(func(hwnd uintptr, msg uint32, lparam, data uintptr) uintptr {
	if msg == 1 && data != 0 {
		call(u32, "SendMessageW", hwnd, 0x467, 1, data)
	}
	return 0
})

func (w *wizard) pick(initial string) string {
	var display [260]uint16
	var result [32768]uint16
	init, _ := syscall.UTF16PtrFromString(initial)
	title := wide("Выберите диск или папку ANIKAI")
	var pin runtime.Pinner
	pin.Pin(&display[0])
	pin.Pin(title)
	if init != nil {
		pin.Pin(init)
	}
	defer pin.Unpin()

	bi := browseInfo{owner: w.hwnd, display: uintptr(unsafe.Pointer(&display[0])), title: uintptr(unsafe.Pointer(title)), flags: 0x41, callback: browseCallback, param: uintptr(unsafe.Pointer(init))}
	pidl := call(sh32, "SHBrowseForFolderW", unsafe.Pointer(&bi))
	runtime.KeepAlive(init)
	runtime.KeepAlive(title)
	runtime.KeepAlive(display)
	if pidl == 0 {
		return ""
	}
	defer call(ole32, "CoTaskMemFree", pidl)
	if call(sh32, "SHGetPathFromIDListW", pidl, unsafe.Pointer(&result[0])) == 0 {
		return ""
	}
	return syscall.UTF16ToString(result[:])
}
func (w *wizard) busy(b bool) {
	for _, h := range []uintptr{w.folder, w.browse, w.install, w.repair, w.launch, w.portable, w.close, w.shortcuts, w.run} {
		enable(h, !b)
	}
}
func (w *wizard) start(mode, portable string) {
	if w.worker != nil {
		return
	}
	p, e := w.path()
	if e != nil {
		message(w.hwnd, e.Error(), 48)
		return
	}
	target := filepath.Join(p, version)
	if e = validateInstallTarget(target); e != nil {
		message(w.hwnd, e.Error(), 48)
		return
	}
	if mode == "launch" {
		if !ready(target) {
			message(w.hwnd, "Сначала установите ANIKAI.", 48)
			return
		}
		if _, e = os.Stat(filepath.Join(target, "smoke-failed.txt")); e == nil && message(w.hwnd, "Автопроверка запуска не пройдена. Открыть для диагностики?", 0x34) != 6 {
			return
		}
	}
	exe, e := os.Executable()
	if e != nil {
		message(w.hwnd, e.Error(), 16)
		return
	}
	f, e := os.CreateTemp(w.root, "wizard-worker-*.log")
	if e != nil {
		message(w.hwnd, e.Error(), 16)
		return
	}
	w.logFile = f.Name()
	cmd := exec.Command(exe, "--"+mode+"-worker")
	cmd.Env = append(os.Environ(), "ANIKAI_INSTALL_PARENT="+p, "ANIKAI_PORTABLE_PARENT="+portable)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cmd.Stdout = f
	cmd.Stderr = f
	if e = cmd.Start(); e != nil {
		f.Close()
		message(w.hwnd, e.Error(), 16)
		return
	}
	f.Close()
	w.mode = mode
	w.chosen = p
	w.worker = cmd
	w.done = make(chan error, 1)
	go func() { w.done <- cmd.Wait() }()
	w.lastLog = ""
	txt(w.log, "")
	txt(w.status, "Выполняется операция. Не закрывайте окно.")
	call(u32, "SendMessageW", w.progress, 0x402, 0, 0)
	w.busy(true)
}
func (w *wizard) tick() {
	if w.worker == nil {
		return
	}
	b, _ := os.ReadFile(w.logFile)
	s := string(b)
	if s != w.lastLog {
		w.lastLog = s
		shown := s
		if len(shown) > 24000 {
			shown = shown[len(shown)-24000:]
			for len(shown) > 0 && (shown[0]&0xc0) == 0x80 {
				shown = shown[1:]
			}
		}
		txt(w.log, strings.ReplaceAll(strings.ReplaceAll(shown, "\r\n", "\n"), "\n", "\r\n"))
		call(u32, "SendMessageW", w.log, 0xB1, 0x7fffffff, 0x7fffffff)
		call(u32, "SendMessageW", w.log, 0xB7, 0, 0)
		n, label := wizardProgress(s)
		call(u32, "SendMessageW", w.progress, 0x402, uintptr(n), 0)
		txt(w.status, label)
	}
	select {
	case e := <-w.done:
		w.worker = nil
		w.busy(false)
		if e != nil {
			txt(w.status, "Операция не завершена. См. журнал ниже.")
			message(w.hwnd, "Операция не завершена: "+e.Error()+"\nЖурнал: "+filepath.Join(w.root, "install.log"), 48)
			return
		}
		call(u32, "SendMessageW", w.progress, 0x402, 100, 0)
		txt(w.status, "Операция успешно завершена.")
		if w.mode == "install" || w.mode == "repair" {
			dir := filepath.Join(w.chosen, version)
			if call(u32, "SendMessageW", w.shortcuts, 0xF0, 0, 0) == 1 {
				if e := makeShortcuts(dir, w.previous); e != nil {
					message(w.hwnd, "Установка завершена, но ярлыки не созданы: "+e.Error(), 48)
				}
			}
			w.previous = w.chosen
			txt(w.status, "ANIKAI установлен. Можно открыть программу.")
			if call(u32, "SendMessageW", w.run, 0xF0, 0, 0) == 1 {
				w.start("launch", "")
			}
		}
	default:
	}
}
func wndProc(h uintptr, msg uint32, wp, lp uintptr) uintptr {
	w := ui
	if w == nil {
		return call(u32, "DefWindowProcW", h, uintptr(msg), wp, lp)
	}
	switch msg {
	case 0x111:
		id := int(wp & 0xffff)
		switch id {
		case idPath:
			if wp>>16 == 0x300 && w.folder != 0 && w.final != 0 {
				w.updatePath()
			}
		case idBrowse:
			if p := w.pick(readText(w.folder)); p != "" {
				txt(w.folder, p)
			}
		case idInstall:
			w.start("install", "")
		case idRepair:
			if message(h, "Закройте ANIKAI. Скачать и проверить компоненты заново?", 0x34) == 6 {
				w.start("repair", "")
			}
		case idLaunch:
			w.start("launch", "")
		case idPortable:
			if p := w.pick(readText(w.folder)); p != "" {
				w.start("portable", p)
			}
		case idClose:
			call(u32, "SendMessageW", h, 0x10, 0, 0)
		case idLogs:
			call(sh32, "ShellExecuteW", h, wide("open"), wide(w.root), 0, 0, 1)
		}
		return 0
	case 0x113:
		w.tick()
		return 0
	case 0x10:
		if w.worker != nil {
			message(h, "Дождитесь окончания операции.", 48)
			return 0
		}
		call(u32, "DestroyWindow", h)
		return 0
	case 2:
		call(u32, "KillTimer", h, 1)
		call(u32, "PostQuitMessage", 0)
		return 0
	}
	return call(u32, "DefWindowProcW", h, uintptr(msg), wp, lp)
}
func startGUI() error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	hr := call(ole32, "OleInitialize", 0)
	if int32(hr) < 0 {
		return fmt.Errorf("Windows COM: 0x%x", uint32(hr))
	}
	defer call(ole32, "OleUninitialize")
	if p := u32.NewProc("SetProcessDPIAware"); p.Find() == nil {
		p.Call()
	}
	call(comctl, "InitCommonControls")
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		return fmt.Errorf("LOCALAPPDATA unavailable")
	}
	root := filepath.Join(base, "ANIKAI-Direct")
	if e := os.MkdirAll(root, 0755); e != nil {
		return e
	}
	parent, e := selectedParent(root, os.Getenv("ANIKAI_INSTALL_PARENT"))
	if e != nil {
		parent = root
	}
	w := &wizard{root: root, previous: parent, scale: 96}
	ui = w
	defer func() { ui = nil }()
	if p := u32.NewProc("GetDpiForSystem"); p.Find() == nil {
		v, _, _ := p.Call()
		if v >= 96 && v <= 240 {
			w.scale = int(v)
		}
	}
	var area struct{ left, top, right, bottom int32 }
	if call(u32, "SystemParametersInfoW", 0x30, 0, unsafe.Pointer(&area), 0) != 0 {
		maxScale := int(area.bottom-area.top) * 96 / 650
		maxWidth := int(area.right-area.left) * 96 / 760
		if maxWidth < maxScale {
			maxScale = maxWidth
		}
		if maxScale < w.scale && maxScale >= 72 {
			w.scale = maxScale
		}
	}
	if area.right <= area.left || area.bottom <= area.top {
		area.right = 1024
		area.bottom = 768
	}
	w.instance = call(k32, "GetModuleHandleW", 0)
	name, _ := syscall.UTF16PtrFromString("ANIKAI_Native_Setup_Fix3")
	var classPin runtime.Pinner
	classPin.Pin(name)
	defer classPin.Unpin()
	wc := winClass{proc: syscall.NewCallback(wndProc), instance: w.instance, cursor: call(u32, "LoadCursorW", 0, 32512), background: 16, name: uintptr(unsafe.Pointer(name))}
	wc.size = uint32(unsafe.Sizeof(wc))
	if call(u32, "RegisterClassExW", unsafe.Pointer(&wc)) == 0 {
		return fmt.Errorf("cannot register setup window")
	}
	w.hwnd = call(u32, "CreateWindowExW", 0, unsafe.Pointer(name), wide("ANIKAI 7.0 Beta 6 — Мастер установки"), 0x00CA0000, uintptr(int(area.left)+(int(area.right-area.left)-int(w.px(760)))/2), uintptr(int(area.top)+(int(area.bottom-area.top)-int(w.px(650)))/2), w.px(760), w.px(650), 0, 0, w.instance, 0)
	if w.hwnd == 0 {
		return fmt.Errorf("cannot create setup window")
	}
	runtime.KeepAlive(name)
	w.font = call(g32, "CreateFontW", w.px(18), 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, wide("Segoe UI"))
	defer call(g32, "DeleteObject", w.font)
	w.control("STATIC", "ANIKAI 7.0  |  Beta 6", 0, 0, 0, 22, 18, 700, 30)
	w.control("STATIC", "Выберите диск и папку установки. Личная медиатека не изменяется.", 0, 0, 0, 22, 58, 700, 25)
	w.control("STATIC", "Папка установки:", 0, 0, 0, 22, 99, 700, 24)
	w.folder = w.control("EDIT", parent, idPath, 0x10080, 0x200, 22, 126, 550, 33)
	w.browse = w.control("BUTTON", "Обзор…", idBrowse, 0x10000, 0, 586, 126, 138, 33)
	w.final = w.control("EDIT", "", 0, 0x880, 0, 22, 169, 700, 33)
	w.updatePath()
	w.shortcuts = w.control("BUTTON", "Создать ярлыки на рабочем столе и в меню Пуск", idShortcuts, 0x10003, 0, 22, 213, 690, 27)
	call(u32, "SendMessageW", w.shortcuts, 0xF1, 1, 0)
	w.run = w.control("BUTTON", "Открыть ANIKAI после установки", idRun, 0x10003, 0, 22, 245, 690, 27)
	call(u32, "SendMessageW", w.run, 0xF1, 1, 0)
	w.install = w.control("BUTTON", "Установить", idInstall, 0x10001, 0, 22, 285, 164, 37)
	w.repair = w.control("BUTTON", "Восстановить", idRepair, 0x10000, 0, 195, 285, 164, 37)
	w.launch = w.control("BUTTON", "Открыть ANIKAI", idLaunch, 0x10000, 0, 368, 285, 164, 37)
	w.portable = w.control("BUTTON", "Экспорт Portable", idPortable, 0x10000, 0, 541, 285, 183, 37)
	statusText := "Для чистой установки нужен интернет."
	if offlineOnly == "yes" {
		statusText = "Все компоненты внутри EXE. Интернет для установки не нужен."
	}
	w.status = w.control("STATIC", statusText, 0, 0, 0, 22, 338, 700, 25)
	w.progress = w.control("msctls_progress32", "", 0, 0, 0, 22, 365, 702, 18)
	w.log = w.control("EDIT", "Журнал установки появится здесь.", 0, 0x00200844, 0x200, 22, 395, 702, 150)
	w.logs = w.control("BUTTON", "Открыть журналы", idLogs, 0x10000, 0, 22, 559, 190, 34)
	w.close = w.control("BUTTON", "Закрыть", idClose, 0x10000, 0, 586, 559, 138, 34)
	for _, h := range []uintptr{w.folder, w.browse, w.final, w.shortcuts, w.run, w.install, w.repair, w.launch, w.portable, w.status, w.progress, w.log, w.logs, w.close} {
		if h == 0 {
			return fmt.Errorf("failed creating installer control")
		}
	}
	call(u32, "SetTimer", w.hwnd, 1, 350, 0)
	call(u32, "ShowWindow", w.hwnd, 5)
	call(u32, "UpdateWindow", w.hwnd)
	call(u32, "SetFocus", w.folder)
	var m winMsg
	for {
		r := int32(call(u32, "GetMessageW", unsafe.Pointer(&m), 0, 0, 0))
		if r == 0 {
			break
		}
		if r < 0 {
			return fmt.Errorf("Windows message loop error")
		}
		if call(u32, "IsDialogMessageW", w.hwnd, unsafe.Pointer(&m)) == 0 {
			call(u32, "TranslateMessage", unsafe.Pointer(&m))
			call(u32, "DispatchMessageW", unsafe.Pointer(&m))
		}
	}
	return nil
}
