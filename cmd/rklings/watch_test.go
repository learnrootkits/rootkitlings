package main

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/learnrootkits/rootkitlings/internal/build"
	"github.com/learnrootkits/rootkitlings/internal/catalog"
	"github.com/learnrootkits/rootkitlings/internal/setup"
	"github.com/learnrootkits/rootkitlings/internal/state"
	"github.com/learnrootkits/rootkitlings/internal/validate"
)

const watchTimeout = 5 * time.Second

func watchedExercise(t *testing.T, id string) (*catalog.Exercise, string) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "main.c")
	if err := os.WriteFile(path, []byte("a"), 0o600); err != nil {
		t.Fatal(err)
	}
	return &catalog.Exercise{ID: id, Source: dir, EditableFiles: []string{"main.c"}}, path
}

func appendTo(t *testing.T, path string) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, append(data, 'x'), 0o600); err != nil {
		t.Fatal(err)
	}
}

// watchHarness runs a watcher whose checks report on started and then block
// until the test sends their result.
type watchHarness struct {
	started chan string
	results chan bool
	keys    chan byte
	next    chan struct{}
	views   chan string
	done    chan struct{}
	cancel  context.CancelFunc
}

func startWatch(t *testing.T, first, second *catalog.Exercise) *watchHarness {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	h := &watchHarness{
		started: make(chan string, 10), results: make(chan bool, 10),
		keys: make(chan byte), next: make(chan struct{}, 10),
		views: make(chan string, 10),
		done:  make(chan struct{}), cancel: cancel,
	}
	w := &watcher{
		interval: 5 * time.Millisecond, keys: h.keys, stop: cancel,
		check: func(ex *catalog.Exercise) bool {
			h.started <- ex.ID
			return <-h.results
		},
		status: func(string) {},
		list:   func() { h.views <- "list" },
		read:   func(*catalog.Exercise) { h.views <- "read" },
		show:   func() { h.views <- "show" },
		next: func() *catalog.Exercise {
			h.next <- struct{}{}
			return second
		},
	}
	go func() {
		defer close(h.done)
		w.run(ctx, first)
	}()
	t.Cleanup(cancel)
	return h
}

func (h *watchHarness) wantCheck(t *testing.T, id string) {
	t.Helper()
	select {
	case got := <-h.started:
		if got != id {
			t.Fatalf("checked %q, want %q", got, id)
		}
	case <-time.After(watchTimeout):
		t.Fatalf("no check of %q", id)
	}
}

func (h *watchHarness) wantNoCheck(t *testing.T) {
	t.Helper()
	select {
	case got := <-h.started:
		t.Fatalf("unexpected check of %q", got)
	case <-time.After(100 * time.Millisecond):
	}
}

func (h *watchHarness) wantStopped(t *testing.T) {
	t.Helper()
	select {
	case <-h.done:
	case <-time.After(watchTimeout):
		t.Fatal("run() did not return")
	}
}

func TestScanFilesKeepsMissingFile(t *testing.T) {
	ex, path := watchedExercise(t, "one")
	before := scanFiles(ex, nil)
	if len(before) != 1 {
		t.Fatalf("scanFiles() = %v, want one file", before)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if after := scanFiles(ex, before); !maps.Equal(before, after) {
		t.Fatalf("scanFiles() = %v, want %v", after, before)
	}
}

func TestNextExerciseFollowsCourseOrder(t *testing.T) {
	cat := &catalog.Catalog{Exercises: []catalog.Exercise{{ID: "a"}, {ID: "b"}, {ID: "c"}}}
	if got := nextExercise(cat, func(id string) bool { return id == "a" }); got == nil || got.ID != "b" {
		t.Fatalf("nextExercise() = %v, want b", got)
	}
	if got := nextExercise(cat, func(string) bool { return true }); got != nil {
		t.Fatalf("nextExercise() = %v, want nil", got)
	}
}

func TestWatchChecksOnStartAndSave(t *testing.T) {
	ex, path := watchedExercise(t, "one")
	h := startWatch(t, ex, nil)
	h.wantCheck(t, "one")
	h.results <- false
	h.wantNoCheck(t)
	appendTo(t, path)
	h.wantCheck(t, "one")
	h.results <- false
	h.wantNoCheck(t)
}

func TestWatchSaveDuringCheckRunsOnceMore(t *testing.T) {
	ex, path := watchedExercise(t, "one")
	h := startWatch(t, ex, nil)
	h.wantCheck(t, "one")
	appendTo(t, path)
	time.Sleep(20 * time.Millisecond)
	appendTo(t, path)
	h.wantNoCheck(t)
	h.results <- false
	h.wantCheck(t, "one")
	h.results <- false
	h.wantNoCheck(t)
}

func TestWatchRerunKey(t *testing.T) {
	ex, _ := watchedExercise(t, "one")
	h := startWatch(t, ex, nil)
	h.wantCheck(t, "one")
	h.keys <- 'r'
	h.results <- false
	h.wantNoCheck(t)
	h.keys <- 'r'
	h.wantCheck(t, "one")
	h.results <- false
}

func TestWatchNextNeedsPass(t *testing.T) {
	first, path := watchedExercise(t, "one")
	second, _ := watchedExercise(t, "two")
	h := startWatch(t, first, second)
	h.wantCheck(t, "one")
	h.results <- false
	h.wantNoCheck(t)
	h.keys <- 'n'
	h.wantNoCheck(t)
	if len(h.next) != 0 {
		t.Fatal("n moved on without a pass")
	}
	appendTo(t, path)
	h.wantCheck(t, "one")
	h.results <- true
	h.wantNoCheck(t)
	h.keys <- 'n'
	h.wantCheck(t, "two")
	h.results <- false
}

func TestWatchStopsWithoutNextExercise(t *testing.T) {
	ex, _ := watchedExercise(t, "one")
	h := startWatch(t, ex, nil)
	h.wantCheck(t, "one")
	h.results <- true
	h.wantNoCheck(t)
	h.keys <- 'n'
	h.wantStopped(t)
}

func TestWatchQuitWaitsForCheck(t *testing.T) {
	for name, quit := range map[string]func(*watchHarness){
		"key":    func(h *watchHarness) { h.keys <- 'q' },
		"signal": func(h *watchHarness) { h.cancel() },
	} {
		t.Run(name, func(t *testing.T) {
			ex, _ := watchedExercise(t, "one")
			h := startWatch(t, ex, nil)
			h.wantCheck(t, "one")
			quit(h)
			select {
			case <-h.done:
				t.Fatal("run() returned during a check")
			case <-time.After(50 * time.Millisecond):
			}
			h.results <- false
			h.wantStopped(t)
		})
	}
}

func TestNothingToEditNamesTheRightCommand(t *testing.T) {
	for _, test := range []struct {
		ex   catalog.Exercise
		want string
	}{
		{catalog.Exercise{Code: "D00", Kind: "deployment"},
			"D00 is interactive: use ./rklings run D00, then ./rklings complete D00"},
		{catalog.Exercise{Code: "P00", Kind: "final-project"},
			"P00 has nothing to edit: use ./rklings validate P00"},
		{catalog.Exercise{Code: "L00", EditableFiles: []string{"main.c"}}, ""},
	} {
		if got := nothingToEdit(&test.ex); got != test.want {
			t.Errorf("nothingToEdit(%s) = %q, want %q", test.ex.Code, got, test.want)
		}
	}
}

func TestWatchListKeyReturnsToTheExercise(t *testing.T) {
	ex, _ := watchedExercise(t, "one")
	h := startWatch(t, ex, nil)
	h.wantCheck(t, "one")
	h.results <- true
	h.wantNoCheck(t)
	for _, step := range []struct {
		key  byte
		want string
	}{{'l', "list"}, {'n', "show"}} { // any key leaves the list, and does only that
		h.keys <- step.key
		select {
		case got := <-h.views:
			if got != step.want {
				t.Fatalf("key %q showed %q, want %q", step.key, got, step.want)
			}
		case <-time.After(watchTimeout):
			t.Fatalf("key %q showed nothing", step.key)
		}
	}
	if len(h.next) != 0 {
		t.Fatal("leaving the list also moved on")
	}
}

func TestWatchReadKey(t *testing.T) {
	ex, _ := watchedExercise(t, "one")
	h := startWatch(t, ex, nil)
	h.wantCheck(t, "one")
	h.results <- false
	h.wantNoCheck(t) // let the loop finish the check before a key arrives
	h.keys <- 'd'
	select {
	case got := <-h.views:
		if got != "read" {
			t.Fatalf("d showed %q, want read", got)
		}
	case <-time.After(watchTimeout):
		t.Fatal("d showed nothing")
	}
	h.wantNoCheck(t) // reading does not trigger a check
}

func TestScreen(t *testing.T) {
	ex := &catalog.Exercise{Code: "L03", Title: "Expose module state in /proc"}
	got := screen{
		ex: ex, path: "exercises/L03-proc-status/README.md", done: 8, total: 32,
		elapsed: 1240 * time.Millisecond, headline: "[ ] Your turn", body: "  body\n",
	}.String()
	want := `
  rootkitlings  ━━━━━━──────────────────  8/32

  L03  Expose module state in /proc
  exercises/L03-proc-status/README.md   checked in 1.2 s
  ────────────────────────────────────────────────────────

  [ ] Your turn

  body

  ────────────────────────────────────────────────────────
  save check   r check again   l list   d read   q quit
`
	if got = ansi.ReplaceAllString(got, ""); got != want {
		t.Errorf("screen =\n%s\nwant\n%s", got, want)
	}
	if got := (screen{ex: ex, total: 32, passed: true}).String(); !strings.Contains(
		ansi.ReplaceAllString(got, ""), "  n next   r check again   l list   d read   q quit\n") {
		t.Errorf("a passed exercise does not offer n:\n%s", got)
	}
}

var ansi = regexp.MustCompile("\x1b\\[[0-9;]*m")

func TestVerdict(t *testing.T) {
	todo := []validate.TODO{{File: "exercises/L03/core/main.c", Line: 8, Text: "TODO 2: log it"}}
	broken := &build.CompileError{Target: "L03", Err: errors.New("exit status 2"), Output: "main.c:1:1: error: bad"}
	for _, test := range []struct {
		name     string
		todos    []validate.TODO
		err      error
		headline string
		body     string
	}{
		{"todos", todo, nil, "[ ] Your turn", "  core/main.c:8   TODO 2: log it\n"},
		{"no module yet", todo, build.ErrNoModule, "[ ] Your turn", "  core/main.c:8   TODO 2: log it\n"},
		{"broken with todos", todo, broken, "[-] Does not compile",
			"  main.c:1:1: error: bad\n\n  core/main.c:8   TODO 2: log it\n"},
		{"broken", nil, fmt.Errorf("case: %w", broken), "[-] Does not compile", "  main.c:1:1: error: bad\n"},
		{"failed checks", nil, fmt.Errorf("1 %w", validate.ErrChecks), "[-] Not yet", ""},
		{"other", nil, errors.New("VM boot failed"), "[-] Could not check", "  VM boot failed\n"},
		{"passed", nil, nil, "[+] Exercise passed", ""},
	} {
		headline, body := verdict("exercises/L03", test.todos, test.err)
		headline, body = ansi.ReplaceAllString(headline, ""), ansi.ReplaceAllString(body, "")
		if headline != test.headline || body != test.body {
			t.Errorf("%s: verdict() = %q, %q, want %q, %q", test.name, headline, body, test.headline, test.body)
		}
	}
}

// Leaving with n must not wait for the replacement guest, and must remove it.
func TestWatchLeavesWhileNextGuestBoots(t *testing.T) {
	data, bin := t.TempDir(), t.TempDir()
	boots := filepath.Join(data, "boots")
	write := func(path, content string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(data, "cache", setup.VMImageName), "")
	write(filepath.Join(data, "ssh", "id_ed25519.pub"), "ssh-ed25519 key")
	write(filepath.Join(bin, "qemu-img"), "#!/bin/sh\necho boot >> "+boots+"\n")
	write(filepath.Join(bin, "qemu-system-x86_64"), "#!/bin/sh\nexec sleep 60\n")
	write(filepath.Join(bin, "mkisofs"), "#!/bin/sh\n")
	write(filepath.Join(bin, "scp"), "#!/bin/sh\n")
	// Only the first guest ever answers.
	write(filepath.Join(bin, "ssh"), "#!/bin/sh\ntest \"$(wc -l < "+boots+")\" -eq 1\n")
	t.Setenv("RKLINGS_DATA_DIR", data)
	t.Setenv("RKLINGS_NO_PROGRESS", "")
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))

	ex, _ := watchedExercise(t, "one")
	cat := &catalog.Catalog{Exercises: []catalog.Exercise{*ex}}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	keys, done := make(chan byte), make(chan struct{})
	go func() {
		defer close(done)
		watch(ctx, t.TempDir(), cat, ex, keys, func(run func()) { run() })
	}()
	deadline := time.Now().Add(watchTimeout)
	for !state.Load().IsDone("one") {
		if time.Now().After(deadline) {
			t.Fatal("the exercise did not pass")
		}
		time.Sleep(10 * time.Millisecond)
	}
	time.Sleep(200 * time.Millisecond) // let the replacement start booting
	keys <- 'n'
	select {
	case <-done:
	case <-time.After(watchTimeout):
		t.Fatal("watch() waited for a guest nobody needs")
	}
	left, err := os.ReadDir(filepath.Join(data, "tmp"))
	if err != nil {
		t.Fatal(err)
	}
	if len(left) != 0 {
		t.Fatalf("watch() left %v", left)
	}
}

func TestNarrateBootShowsPhases(t *testing.T) {
	var lines []string
	status := func(m string) { lines = append(lines, m) }
	guest := &validate.Guest{}
	take := narrateBoot(status, func() (*validate.Guest, error) { return guest, nil })

	got, err := take()
	if err != nil || got != guest {
		t.Fatalf("take() = %v, %v; want the guest, nil", got, err)
	}
	if want := []string{"booting guest", "guest ready"}; !slices.Equal(lines, want) {
		t.Fatalf("status lines = %v, want %v", lines, want)
	}
}

func TestNarrateBootStaysSilentOnReadyWhenBootFails(t *testing.T) {
	var lines []string
	status := func(m string) { lines = append(lines, m) }
	wantErr := errors.New("boot failed")
	take := narrateBoot(status, func() (*validate.Guest, error) { return nil, wantErr })

	if _, err := take(); err != wantErr {
		t.Fatalf("take() err = %v, want %v", err, wantErr)
	}
	if want := []string{"booting guest"}; !slices.Equal(lines, want) {
		t.Fatalf("status lines = %v, want %v", lines, want)
	}
}
