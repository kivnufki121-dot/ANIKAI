package main

import (
	"archive/tar"
	"archive/zip"
	"bufio"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"crypto/sha512"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

//go:generate go run pack.go
//go:embed project.zip
var project []byte

const version = "7.0.0-rc.1"
const electronVersion = "45.6.2"
const electronFile = "electron-v" + electronVersion + "-win32-x64.zip"
const electronBase = "https://github.com/electron/electron/releases/download/v" + electronVersion + "/"
const hlsVersion = "1.6.19"
const hlsTar = "https://registry.npmjs.org/hls.js/-/hls.js-" + hlsVersion + ".tgz"
const hlsMetadata = "https://registry.npmjs.org/hls.js/" + hlsVersion

func safePath(root, name string) (string, error) {
	if name == "" || strings.ContainsAny(name, "\\:") || strings.HasPrefix(name, "/") {
		return "", errors.New("unsafe archive path")
	}
	for _, p := range strings.Split(strings.TrimSuffix(name, "/"), "/") {
		if p == "" || p == "." || p == ".." || strings.HasSuffix(p, ".") || strings.HasSuffix(p, " ") {
			return "", errors.New("unsafe archive component")
		}
		stem := strings.ToUpper(strings.Split(p, ".")[0])
		if stem == "CON" || stem == "PRN" || stem == "AUX" || stem == "NUL" || (len(stem) == 4 && (strings.HasPrefix(stem, "COM") || strings.HasPrefix(stem, "LPT")) && stem[3] >= '0' && stem[3] <= '9') {
			return "", errors.New("reserved Windows name")
		}
	}
	p := filepath.Join(root, filepath.FromSlash(name))
	rel, e := filepath.Rel(root, p)
	if e != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", errors.New("unsafe archive path")
	}
	return p, nil
}
func unpack(z *zip.Reader, root string) error {
	var total uint64
	seen := map[string]bool{}
	for _, f := range z.File {
		if f.UncompressedSize64 > 512<<20 || total+f.UncompressedSize64 > 1024<<20 {
			return errors.New("archive too large")
		}
		total += f.UncompressedSize64
		p, e := safePath(root, f.Name)
		if e != nil {
			return e
		}
		k := strings.ToLower(p)
		if seen[k] {
			return errors.New("duplicate archive path")
		}
		seen[k] = true
		if f.Mode()&os.ModeSymlink != 0 {
			return errors.New("symlink not allowed")
		}
		if f.FileInfo().IsDir() {
			if e = os.MkdirAll(p, 0755); e != nil {
				return e
			}
			continue
		}
		if e = os.MkdirAll(filepath.Dir(p), 0755); e != nil {
			return e
		}
		r, e := f.Open()
		if e != nil {
			return e
		}
		w, e := os.OpenFile(p, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
		if e != nil {
			r.Close()
			return e
		}
		n, e := io.Copy(w, io.LimitReader(r, int64(f.UncompressedSize64)+1))
		re := r.Close()
		we := w.Close()
		if e != nil {
			return e
		}
		if re != nil {
			return re
		}
		if we != nil {
			return we
		}
		if n != int64(f.UncompressedSize64) {
			return errors.New("archive size mismatch")
		}
	}
	return nil
}
func expectedHash(b []byte, name string) (string, error) {
	for _, l := range strings.Split(string(b), "\n") {
		f := strings.Fields(l)
		if len(f) == 2 && strings.TrimPrefix(f[1], "*") == name {
			if v, e := hex.DecodeString(f[0]); e == nil && len(v) == 32 {
				return strings.ToLower(f[0]), nil
			}
		}
	}
	return "", errors.New("missing SHA256")
}
func permitted(host, origin string) bool {
	if origin == "github.com" {
		return host == "github.com" || host == "release-assets.githubusercontent.com" || host == "objects.githubusercontent.com"
	}
	return origin == "registry.npmjs.org" && host == origin
}
func get(addr string, w io.Writer, max int64) (retErr error) {
	defer func() {
		if retErr != nil {
			retErr = fmt.Errorf("%s: %w", addr, retErr)
		}
	}()
	req, e := http.NewRequest("GET", addr, nil)
	if e != nil {
		return e
	}
	origin := req.URL.Hostname()
	if req.URL.Scheme != "https" || req.URL.User != nil || !permitted(origin, origin) {
		return errors.New("invalid download URL")
	}
	client := &http.Client{Timeout: 12 * time.Minute, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) > 4 || r.URL.Scheme != "https" || r.URL.User != nil || !permitted(r.URL.Hostname(), origin) {
			return errors.New("unexpected redirect")
		}
		return nil
	}}
	r, e := client.Do(req)
	if e != nil {
		return e
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return fmt.Errorf("download HTTP %d", r.StatusCode)
	}
	n, e := io.Copy(w, io.LimitReader(r.Body, max+1))
	if n > max {
		return errors.New("download too large")
	}
	return e
}
func fetchElectron(stage string) error {
	var sums bytes.Buffer
	if e := getComponent(electronBase+"SHASUMS256.txt", "SHASUMS256.txt", &sums, 1<<20); e != nil {
		return e
	}
	want, e := expectedHash(sums.Bytes(), electronFile)
	if e != nil {
		return e
	}
	tmp, e := os.CreateTemp(stage, "electron-*.zip")
	if e != nil {
		return e
	}
	defer os.Remove(tmp.Name())
	h := sha256.New()
	e = getComponent(electronBase+electronFile, electronFile, io.MultiWriter(tmp, h), 350<<20)
	ce := tmp.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	if hex.EncodeToString(h.Sum(nil)) != want {
		return errors.New("Electron SHA256 mismatch")
	}
	z, e := zip.OpenReader(tmp.Name())
	if e != nil {
		return e
	}
	defer z.Close()
	return unpack(&z.Reader, filepath.Join(stage, "runtime"))
}
func verifyHLS(data []byte, integrity string) error {
	want, e := base64.StdEncoding.DecodeString(strings.TrimPrefix(integrity, "sha512-"))
	if e != nil || !strings.HasPrefix(integrity, "sha512-") || len(want) != 64 {
		return errors.New("missing SHA512 integrity")
	}
	actual := sha512.Sum512(data)
	if !bytes.Equal(want, actual[:]) {
		return errors.New("Package SHA512 mismatch")
	}
	return nil
}
func unpackHLS(data []byte, dist string) error {
	return unpackLibrary(data, dist, map[string]string{"package/dist/hls.min.js": "hls.min.js", "package/LICENSE": "HLS-LICENSE.txt"})
}
func unpackLibrary(data []byte, dist string, files map[string]string) error {
	gz, e := gzip.NewReader(bytes.NewReader(data))
	if e != nil {
		return e
	}
	defer gz.Close()
	// dash.js 5.2.1 dist alone is 131 MB; bound the entire inflated tar,
	// not just the handful of selected files.
	bounded := &io.LimitedReader{R: gz, N: (256 << 20) + 1}
	r := tar.NewReader(bounded)
	seen := map[string]bool{}
	for {
		h, e := r.Next()
		if e == io.EOF {
			break
		}
		if bounded.N == 0 {
			return errors.New("inflated npm archive exceeds 256 MiB")
		}
		if e != nil {
			return fmt.Errorf("npm archive read: %w", e)
		}
		name, ok := files[h.Name]
		if !ok {
			continue
		}
		if seen[name] || h.Typeflag != tar.TypeReg || h.Size <= 0 || h.Size > 10<<20 {
			return errors.New("invalid npm archive member")
		}
		v, e := io.ReadAll(io.LimitReader(r, h.Size+1))
		if e != nil || int64(len(v)) != h.Size {
			return errors.New("truncated npm archive member")
		}
		if e = os.WriteFile(filepath.Join(dist, name), v, 0644); e != nil {
			return e
		}
		seen[name] = true
	}
	// Read the remaining gzip stream, including its checksum, under the same cap.
	if _, e = io.Copy(io.Discard, bounded); e != nil {
		return fmt.Errorf("npm archive trailer: %w", e)
	}
	if bounded.N <= 1 {
		return errors.New("inflated npm archive exceeds 256 MiB")
	}
	for _, name := range files {
		if !seen[name] {
			return errors.New("Package missing required file: " + name)
		}
	}
	return nil
}
func fetchHLS(dist string) error {
	return fetchLibrary(dist, "hls.js", hlsVersion, hlsMetadata, hlsTar, map[string]string{"package/dist/hls.min.js": "hls.min.js", "package/LICENSE": "HLS-LICENSE.txt"})
}
func fetchDASH(dist string) error {
	const dashVersion = "5.2.1"
	return fetchLibrary(dist, "dashjs", dashVersion, "https://registry.npmjs.org/dashjs/"+dashVersion, "https://registry.npmjs.org/dashjs/-/dashjs-"+dashVersion+".tgz", map[string]string{"package/dist/modern/umd/dash.all.min.js": "dash.all.min.js", "package/LICENSE.md": "DASH-LICENSE.txt"})
}
func fetchLibrary(dist, name, version, metadataURL, tarURL string, files map[string]string) error {
	var metadata bytes.Buffer
	if e := getComponent(metadataURL, name+"-"+version+".json", &metadata, 2<<20); e != nil {
		return e
	}
	var m struct {
		Name, Version string
		Dist          struct{ Tarball, Integrity string }
	}
	if e := json.Unmarshal(metadata.Bytes(), &m); e != nil {
		return e
	}
	if m.Name != name || m.Version != version || m.Dist.Tarball != tarURL {
		return fmt.Errorf("unexpected %s metadata", name)
	}
	var data bytes.Buffer
	if e := getComponent(tarURL, name+"-"+version+".tgz", &data, 64<<20); e != nil {
		return e
	}
	if e := verifyHLS(data.Bytes(), m.Dist.Integrity); e != nil {
		return e
	}
	return unpackLibrary(data.Bytes(), dist, files)
}
func command(dir string, args ...string) *exec.Cmd {
	exe := filepath.Join(dir, "runtime", "electron.exe")
	cmd := exec.Command(exe, append([]string{filepath.Join(dir, "app")}, args...)...)
	cmd.Dir = filepath.Dir(exe)
	return cmd
}

type smokeResult struct {
	OK, UI, Storage, Decoded, Hls bool
	Complete                      *bool
	Time                          float64
	LocalHlsDecoded               bool
	LocalHlsLevels                int
}

func assessSmoke(b []byte, exitErr error, log io.Writer) error {
	if len(b) > 0 {
		fmt.Fprintln(log, "SMOKE REPORT:", string(b))
	}
	if exitErr != nil {
		return fmt.Errorf("startup check process: %w (see SMOKE REPORT in install.log)", exitErr)
	}
	var r smokeResult
	if e := json.Unmarshal(b, &r); e != nil {
		return fmt.Errorf("missing or invalid smoke report: %w", e)
	}
	if (r.Complete != nil && !*r.Complete) || !r.OK || !r.UI || !r.Storage {
		return errors.New("required UI or SQLite check failed; see SMOKE REPORT")
	}
	if !r.Decoded || r.Time <= 0.3 || !r.Hls || !r.LocalHlsDecoded || r.LocalHlsLevels < 2 {
		fmt.Fprintln(log, "WARNING: media playback not fully verified; required UI and SQLite checks passed.")
		fmt.Println("WARNING: video checks incomplete. ANIKAI will open for manual diagnostics. See install.log.")
	}
	return nil
}
func smoke(dir string, log io.Writer) error {
	report := filepath.Join(dir, "smoke.json")
	os.Remove(report)
	cmd := command(dir, "--smoke-test", "--disable-gpu", "--disable-renderer-backgrounding")
	cmd.WaitDelay = 5 * time.Second
	cmd.Env = append(os.Environ(), "ANIKAI_SMOKE_REPORT="+report, "ELECTRON_ENABLE_LOGGING=1")
	capture, err := os.CreateTemp("", "anikai-startup-*.log")
	if err != nil {
		return err
	}
	defer os.Remove(capture.Name())
	defer capture.Close()
	cmd.Stdout = capture
	cmd.Stderr = capture
	if e := cmd.Start(); e != nil {
		return e
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	var exitErr error
	select {
	case exitErr = <-done:
	case <-time.After(90 * time.Second):
		cmd.Process.Kill()
		<-done
		exitErr = errors.New("smoke timeout")
	}
	if _, err = capture.Seek(0, 0); err == nil {
		_, _ = io.Copy(log, io.LimitReader(capture, 65536))
	}
	b, e := os.ReadFile(report)
	if e != nil {
		fmt.Fprintln(log, "Could not read smoke report:", e)
		if exitErr == nil {
			exitErr = e
		}
	}
	return assessSmoke(b, exitErr, log)
}
func launch(dir string) error {
	log, e := os.OpenFile(filepath.Join(dir, "startup.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
	if e != nil {
		return e
	}
	defer log.Close()
	fmt.Fprintln(log, "\nANIKAI "+version+" manual/normal startup "+time.Now().Format(time.RFC3339))
	cmd := command(dir)
	cmd.Env = append(os.Environ(), "ELECTRON_ENABLE_LOGGING=1")
	cmd.Stdout = log
	cmd.Stderr = log
	if e = cmd.Start(); e != nil {
		fmt.Fprintln(log, e)
		return e
	}
	return cmd.Process.Release()
}
func launchInstalled(dir string) error {
	if _, e := os.Stat(filepath.Join(dir, "smoke-failed.txt")); e == nil {
		fmt.Println("WARNING: automatic startup check did not pass. Downloads were verified and saved.")
		fmt.Println("Manual launch is for diagnostics only; playback is not confirmed.")
		fmt.Println("Reports: " + filepath.Join(dir, "smoke.json") + " and " + filepath.Join(dir, "startup.log"))
		fmt.Print("Press Enter to open ANIKAI for diagnostics, or close to cancel: ")
		if _, e = bufio.NewReader(os.Stdin).ReadString('\n'); e != nil {
			return e
		}
	}
	return launch(dir)
}

// A marker alone is not proof of a usable installation. Verify the app version
// and the small set of files required by the direct boot path.
var requiredFiles = []string{"runtime/electron.exe", "app/package.json", "app/electron/main.cjs", "app/electron/awake.cjs", "app/electron/preload.cjs", "app/electron/system-tray.cjs", "app/dist/index.html", "app/dist/boot.mjs", "app/dist/controller.js", "app/dist/media-tools.mjs", "app/dist/style.css", "app/dist/art/32281-banner.jpg", "app/dist/fonts/manrope-cyrillic-wght-normal.woff2", "app/dist/hls.min.js", "app/dist/hls-test/master.m3u8"}

func ready(dir string) bool {
	b, e := os.ReadFile(filepath.Join(dir, ".ready"))
	if e != nil || string(b) != version {
		return false
	}
	var pkg struct {
		Version string
		Main    string
	}
	b, e = os.ReadFile(filepath.Join(dir, "app", "package.json"))
	if e != nil || json.Unmarshal(b, &pkg) != nil || pkg.Version != version || pkg.Main != "electron/main.cjs" {
		return false
	}
	for _, name := range requiredFiles {
		if st, e := os.Stat(filepath.Join(dir, filepath.FromSlash(name))); e != nil || !st.Mode().IsRegular() || st.Size() == 0 {
			return false
		}
	}
	if offlineOnly == "yes" {
		for _, name := range []string{"app/dist/dash.all.min.js", "app/dist/DASH-LICENSE.txt"} {
			if st, e := os.Stat(filepath.Join(dir, filepath.FromSlash(name))); e != nil || !st.Mode().IsRegular() || st.Size() == 0 {
				return false
			}
		}
	}
	return true
}
func reportExisting(dir string, out io.Writer) error {
	if _, e := os.Stat(filepath.Join(dir, "smoke-failed.txt")); e == nil {
		return errors.New("files installed, but startup check FAILED. Open ANIKAI for diagnostics or use Repair. See install.log")
	} else if !os.IsNotExist(e) {
		return e
	}
	fmt.Fprintln(out, "ANIKAI installed and startup check passed. Use Repair to replace components.")
	return nil
}
func run(mode string) (retErr error) {
	if runtime.GOOS != "windows" || runtime.GOARCH != "amd64" {
		return errors.New("Windows x64 only")
	}
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		return errors.New("LOCALAPPDATA unavailable")
	}
	root := filepath.Join(base, "ANIKAI-Direct")
	if e := os.MkdirAll(root, 0755); e != nil {
		return e
	}
	parent, e := selectedParent(root, os.Getenv("ANIKAI_INSTALL_PARENT"))
	if e != nil {
		return e
	}
	if (mode == "console" || mode == "repair-console" || mode == "startup-fix") && os.Getenv("ANIKAI_INSTALL_PARENT") == "" {
		fmt.Printf("Install parent folder [%s]\nEnter another absolute path, or press Enter to use this folder: ", parent)
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil {
			return err
		}
		if line = strings.TrimSpace(line); line != "" {
			parent, e = validateParent(strings.Trim(line, `"`))
			if e != nil {
				return e
			}
		}
	}
	dir := filepath.Join(parent, version)
	log, e := os.OpenFile(filepath.Join(root, "install.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if e != nil {
		return e
	}
	defer log.Close()
	var out io.Writer = log
	if guiBuild != "yes" || (os.Stdout != nil && os.Stdout.Fd() != ^uintptr(0) && os.Stdout.Fd() != 0) {
		if _, err := os.Stdout.Stat(); err == nil {
			out = io.MultiWriter(log, os.Stdout)
		}
	}
	fmt.Fprintln(log, "\nANIKAI 7.0 RC 1 | "+mode+" | "+time.Now().Format(time.RFC3339))
	defer func() {
		if retErr != nil {
			fmt.Fprintln(log, "ERROR:", retErr)
		}
	}()
	if e = validateInstallTarget(dir); e != nil {
		return e
	}
	if mode == "launch" {
		if !ready(dir) {
			return errors.New("installation incomplete; use Repair")
		}
		return launch(dir)
	}
	if mode == "portable" {
		lockPath := filepath.Join(root, "install.lock")
		release, e := acquireInstallLock(lockPath)
		if e != nil {
			return e
		}
		defer release()
		return exportPortable(dir, os.Getenv("ANIKAI_PORTABLE_PARENT"))
	}
	if mode == "startup-fix" {
		release, e := acquireInstallLock(filepath.Join(root, "install.lock"))
		if e != nil {
			return e
		}
		defer release()
		return fixStartup(dir, out)
	}
	repair := mode == "repair" || mode == "repair-console"
	fmt.Println("ANIKAI Desktop " + version + " - direct installer. No Node.js or npm installation.")
	if offlineOnly == "yes" {
		fmt.Fprintln(out, "Offline installation: Electron, HLS.js and MPEG-DASH are embedded. No component downloads.")
	} else if os.Getenv("ANIKAI_COMPONENTS_DIR") != "" {
		fmt.Fprintln(out, "Offline component mode: "+os.Getenv("ANIKAI_COMPONENTS_DIR"))
	} else {
		fmt.Fprintln(out, "Downloads official Electron, HLS.js and optional dash.js. Internet required for first launch.")
	}
	fmt.Fprintln(out, "No admin rights requested.")
	fmt.Println("Install folder: " + dir)
	lockPath := filepath.Join(root, "install.lock")
	release, e := acquireInstallLock(lockPath)
	if e != nil {
		return e
	}
	defer release()
	if e = validateInstallTarget(dir); e != nil {
		return e
	}
	if ready(dir) && !repair {
		if e = rememberParent(root, parent); e != nil {
			return e
		}
		if mode == "install" {
			return reportExisting(dir, out)
		}
		return launchInstalled(dir)
	}
	if _, e := os.Stat(dir); e == nil && !repair {
		return errors.New("installation incomplete; close ANIKAI and use Repair")
	}
	if e = os.MkdirAll(parent, 0755); e != nil {
		return e
	}
	if e = checkSpace(parent); e != nil {
		return e
	}
	stage, e := os.MkdirTemp(parent, "anikai-stage-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(stage)
	fmt.Fprintln(out, "[1/4] Extracting ANIKAI interface...")
	z, e := zip.NewReader(bytes.NewReader(project), int64(len(project)))
	if e != nil {
		return e
	}
	if e = unpack(z, filepath.Join(stage, "app")); e != nil {
		return e
	}
	if offlineOnly == "yes" {
		fmt.Fprintln(out, "[2/4] Extracting and verifying embedded Electron...")
	} else {
		fmt.Fprintln(out, "[2/4] Downloading and verifying Electron...")
	}
	if e = fetchElectron(stage); e != nil {
		fmt.Fprintln(log, e)
		return e
	}
	if offlineOnly == "yes" {
		fmt.Fprintln(out, "[3/4] Extracting and verifying embedded HLS.js and MPEG-DASH...")
	} else {
		fmt.Fprintln(out, "[3/4] Downloading and verifying HLS.js...")
	}
	if e = fetchHLS(filepath.Join(stage, "app", "dist")); e != nil {
		fmt.Fprintln(log, e)
		return e
	}
	if offlineOnly != "yes" {
		fmt.Fprintln(out, "Downloading and verifying optional MPEG-DASH library...")
	}
	if err := fetchDASH(filepath.Join(stage, "app", "dist")); err != nil {
		if offlineOnly == "yes" {
			return fmt.Errorf("embedded DASH verification failed: %w", err)
		}
		fmt.Fprintln(out, "WARNING: MPEG-DASH unavailable:", err)
		_ = os.Remove(filepath.Join(stage, "app", "dist", "dash.all.min.js"))
	}
	fmt.Fprintln(out, "[4/4] Testing local WebM, HLS, optional DASH and SQLite...")
	if e = smoke(stage, out); e != nil {
		fmt.Fprintln(out, "WARNING: automatic startup check failed:", e)
		if repair {
			return fmt.Errorf("repair not applied; original retained: %w", e)
		}
		// Retain verified downloads and diagnostic evidence; do not claim a passed check.
		if err := os.WriteFile(filepath.Join(stage, "smoke-failed.txt"), []byte(e.Error()), 0600); err != nil {
			return err
		}
	}
	if e = os.WriteFile(filepath.Join(stage, ".ready"), []byte(version), 0600); e != nil {
		return e
	}
	if e = validateInstallTarget(dir); e != nil {
		return e
	}
	backup, e := commitInstallation(stage, dir, repair)
	if e != nil {
		return e
	}
	if backup != "" {
		fmt.Fprintln(out, "Previous installation retained: "+backup)
	}
	fmt.Fprintln(out, "Verified components saved to "+dir)
	if e = rememberParent(root, parent); e != nil {
		return fmt.Errorf("files installed but could not save chosen folder: %w", e)
	}
	if mode != "console" && mode != "repair-console" {
		return reportExisting(dir, out)
	}
	return launchInstalled(dir)
}
func main() {
	if defaultMode == "make-offline" {
		err := buildOffline(os.Args[1:])
		if err != nil {
			fmt.Fprintln(os.Stderr, "BUILD FAILED:", err)
		}
		if len(os.Args) == 1 {
			fmt.Print("Press Enter to close: ")
			bufio.NewReader(os.Stdin).ReadString('\n')
		}
		if err != nil {
			os.Exit(1)
		}
		return
	}
	if offlineOnly == "yes" {
		exe, err := os.Executable()
		if err == nil {
			var b *embeddedBundle
			b, err = openBundle(exe)
			if err == nil {
				b.Close()
			}
		}
		if err != nil {
			if guiBuild == "yes" && len(os.Args) == 1 {
				showGUIError(err.Error())
			} else {
				fmt.Fprintln(os.Stderr, err)
			}
			os.Exit(1)
		}
	}
	mode := defaultMode
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "--startup-fix":
			mode = "startup-fix"
		case "--install-worker":
			mode = "install"
		case "--repair-worker":
			mode = "repair"
		case "--launch-worker":
			mode = "launch"
		case "--portable-worker":
			mode = "portable"
		case "--console":
			mode = "console"
		case "--repair-console":
			mode = "repair-console"
		default:
			fmt.Fprintln(os.Stderr, "Unknown option")
			os.Exit(2)
		}
	} else if guiBuild == "yes" {
		if e := startGUI(); e != nil {
			showGUIError(e.Error())
			os.Exit(1)
		}
		return
	}
	if e := run(mode); e != nil {
		fmt.Fprintln(os.Stderr, "ERROR:", e)
		fmt.Fprintln(os.Stderr, "See %LOCALAPPDATA%\\ANIKAI-Direct\\install.log if available.")
		if mode == "console" || mode == "repair-console" || mode == "startup-fix" {
			fmt.Print("Press Enter to close: ")
			bufio.NewReader(os.Stdin).ReadString('\n')
		}
		os.Exit(1)
	}
	if mode == "startup-fix" {
		fmt.Print("Press Enter to close: ")
		bufio.NewReader(os.Stdin).ReadString('\n')
	}
}
