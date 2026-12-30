package main

import (
	"bytes"
	"context"
	"fmt"
	"maps"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/unix"

	"github.com/learnrootkits/rootkitlings/internal/build"
	"github.com/learnrootkits/rootkitlings/internal/catalog"
	"github.com/learnrootkits/rootkitlings/internal/state"
	"github.com/learnrootkits/rootkitlings/internal/tui"
	"github.com/learnrootkits/rootkitlings/internal/validate"
	"github.com/google/shlex"
	"github.com/spf13/cobra"
)

// fingerprint maps each learner file to its modification time and size.
type fingerprint map[string]string

// scanFiles reads the current fingerprint. Editors can replace a file on save,
// so a file that is briefly missing keeps its previous value.
func scanFiles(ex *catalog.Exercise, previous fingerprint) fingerprint {
	current := make(fingerprint, len(ex.EditableFiles))
	for _, name := range ex.EditableFiles {
		path := filepath.Join(ex.Source, name)
		if info, err := os.Stat(path); err == nil {
			current[path] = fmt.Sprintf("%d %d", info.ModTime().UnixNano(), info.Size())
		} else if old, ok := previous[path]; ok {
			current[path] = old
		}
	}
	return current
}

// nextExercise returns the first unfinished exercise in course order, or nil.
func nextExercise(cat *catalog.Catalog, done func(id string) bool) *catalog.Exercise {
	for i := range cat.Exercises {
		if !done(cat.Exercises[i].ID) {
			return &cat.Exercises[i]
		}
	}
	return nil
}

// watcher reruns check when a learner file changes or a key asks for it.
type watcher struct {
	interval time.Duration
	keys     <-chan byte
	stop     func() // cancels the context given to run
	check    func(*catalog.Exercise) bool
	next     func() *catalog.Exercise // nil ends the session
	list     func()                   // shows the course
	read     func(*catalog.Exercise)  // opens the exercise README in a pager
	show     func()                   // shows the last result again
	status   func(string)
}

// run watches ex until ctx is cancelled. A running check always finishes
// before run returns, so its guest is closed.
func (w *watcher) run(ctx context.Context, ex *catalog.Exercise) {
	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()

	var (
		seen    fingerprint
		result  chan bool // non-nil while a check runs
		passed  bool
		listing bool
	)
	start := func() {
		// Scan first: a save made during the check must trigger another one.
		seen = scanFiles(ex, seen)
		passed, listing = false, false
		finished, current := make(chan bool, 1), ex
		result = finished
		go func() { finished <- w.check(current) }()
	}
	start()
	for {
		ticks := ticker.C
		if result != nil {
			ticks = nil
		}
		select {
		case <-ctx.Done():
			if result != nil {
				w.status("Stopping")
				<-result
			}
			return
		case passed = <-result:
			result = nil
		case <-ticks:
			if current := scanFiles(ex, seen); !maps.Equal(current, seen) {
				start()
			}
		case key := <-w.keys:
			switch {
			case key == 'q':
				w.stop()
			case result != nil:
				// The other keys wait for the result.
			case listing:
				listing = false
				w.show()
			case key == 'l':
				listing = true
				w.list()
			case key == 'd':
				w.read(ex)
			case key == 'r':
				start()
			case key == 'n' && passed:
				if ex = w.next(); ex == nil {
					return
				}
				seen = nil
				start()
			}
		}
	}
}

func watchCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "watch [exercise]",
		Short: "Check an exercise every time you save",
		Args:  cobra.MaximumNArgs(1),
		Run:   runWatch,
	}
}

func runWatch(cmd *cobra.Command, args []string) {
	cat, root := loadCatalog()
	var ex *catalog.Exercise
	if len(args) == 1 {
		ex = findExercise(cat, args[0])
	} else if ex = nextExercise(cat, state.Load().IsDone); ex == nil {
		tui.Pass("Course complete.")
		return
	}
	requirePrerequisites(ex)
	if message := nothingToEdit(ex); message != "" {
		tui.Info("%s", message)
		return
	}
	if _, err := validate.GuestImage(ex); err != nil {
		tui.Fatal("%v", err)
	}
	// Closing the terminal must remove the guest, like Ctrl-C does.
	ctx, release := signal.NotifyContext(cmd.Context(), syscall.SIGHUP)
	defer release()
	keys, pause, restore := readKeys()
	defer restore()
	watch(ctx, root, cat, ex, keys, pause)
}

// nothingToEdit names the command to use for an exercise without learner files.
func nothingToEdit(ex *catalog.Exercise) string {
	switch {
	case len(ex.EditableFiles) != 0:
		return ""
	case ex.Kind == "deployment":
		return fmt.Sprintf("%[1]s is interactive: use ./rklings run %[1]s, then ./rklings complete %[1]s", ex.Code)
	default:
		return fmt.Sprintf("%[1]s has nothing to edit: use ./rklings validate %[1]s", ex.Code)
	}
}

// watch runs the session. It must return normally so every guest is closed:
// do not call tui.Fatal from here.
func watch(ctx context.Context, root string, cat *catalog.Catalog, ex *catalog.Exercise, keys <-chan byte, pause func(func())) {
	ctx, stop := context.WithCancel(ctx)
	// Every exercise with learner files uses the same guest image, so a guest
	// prepared for one exercise also fits the next.
	first := ex
	slot := validate.NewGuestSlot(
		func() (*validate.Guest, error) { return validate.BootGuest(ctx, first) },
		func(guest *validate.Guest) bool {
			_, err := guest.SSH("true")
			return err == nil
		},
	)
	defer func() {
		// Cancel first, so a guest that is still booting ends at once.
		stop()
		slot.Close()
	}()

	s := &session{ctx: ctx, root: root, cat: cat, slot: slot, terminal: isTerminal(os.Stdout), pause: pause}
	w := &watcher{
		interval: 300 * time.Millisecond,
		keys:     keys,
		stop:     stop,
		check:    s.check,
		next:     s.next,
		list:     s.list,
		read:     s.read,
		show:     func() { s.draw(s.last) },
		status:   s.status,
	}
	w.run(ctx, ex)
}

type session struct {
	ctx      context.Context
	root     string
	cat      *catalog.Catalog
	slot     *validate.GuestSlot
	terminal bool
	pause    func(func()) // hands the terminal to a pager and takes it back
	last     string       // the last result, to show again after the list
}

// read shows the exercise README in the learner's pager ($PAGER, else less).
func (s *session) read(ex *catalog.Exercise) {
	if !s.terminal || s.pause == nil {
		return
	}
	// Split PAGER into words so one with its own flags (such as "less -R") works,
	// without handing the string to a shell.
	words, err := shlex.Split(os.Getenv("PAGER"))
	if err != nil || len(words) == 0 {
		words = []string{"less"}
	}
	s.pause(func() {
		cmd := exec.Command(words[0], append(words[1:], ex.Readme)...)
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		_ = cmd.Run()
	})
	s.draw(s.last) // redraw the result the pager cleared
}

func (s *session) check(ex *catalog.Exercise) bool {
	started := time.Now()
	s.draw(s.screen(ex).header())
	s.slot.Prepare()

	// Collect the results and show each step on one status line meanwhile.
	var report bytes.Buffer
	tui.Out, tui.Live = &report, s.status
	todos, err := validate.RemainingTODOs(s.root, ex)
	if err == nil {
		if len(todos) != 0 {
			s.status("building " + ex.ID)
			err = compile(ex, s.cat)
		} else {
			err = validate.RunWithGuest(s.root, ex, s.cat, "", narrateBoot(s.status, s.slot.Take))
			s.slot.Prepare()
		}
	}
	tui.Out, tui.Live = os.Stdout, nil
	if s.ctx.Err() != nil {
		return false
	}

	result := s.screen(ex)
	result.elapsed = time.Since(started)
	result.passed = err == nil && len(todos) == 0
	directory := s.relative(ex.Source)
	result.headline, result.body = verdict(directory, todos, err)
	if len(todos) == 0 {
		result.body = report.String() + result.body
	}
	if result.passed {
		result.body += "\n  " + tui.Dim("solution") + "   " + s.relative(ex.Solution) + "\n"
	}
	s.last = result.String()
	s.draw(s.last)
	return result.passed
}

// narrateBoot makes the guest boot a visible phase on the status line. A VM
// boot is the one slow step with no output of its own, so it otherwise looks
// like a stalled check.
func narrateBoot(status func(string), take func() (*validate.Guest, error)) func() (*validate.Guest, error) {
	return func() (*validate.Guest, error) {
		status("booting guest")
		guest, err := take()
		if err == nil {
			status("guest ready")
		}
		return guest, err
	}
}

func (s *session) screen(ex *catalog.Exercise) screen {
	progress, done := state.Load(), 0
	for _, exercise := range s.cat.Exercises {
		if progress.IsDone(exercise.ID) {
			done++
		}
	}
	return screen{ex: ex, path: s.relative(ex.Readme), done: done, total: len(s.cat.Exercises)}
}

func (s *session) next() *catalog.Exercise {
	next := nextExercise(s.cat, state.Load().IsDone)
	if next == nil {
		tui.Pass("Course complete.")
		return nil
	}
	if message := nothingToEdit(next); message != "" {
		tui.Info("%s", message)
		return nil
	}
	return next
}

func (s *session) list() {
	var out strings.Builder
	printList(&out, s.cat)
	s.draw("\n" + indent(out.String()) + "\n  " + tui.Bold("any key") + " " + tui.Dim("back") + "\n")
}

// relative shortens a path inside the repository.
func (s *session) relative(path string) string {
	if short, err := filepath.Rel(s.root, path); err == nil {
		return short
	}
	return path
}

func (s *session) draw(text string) {
	if s.terminal {
		fmt.Print("\033[H\033[2J")
	}
	fmt.Print(text)
}

// status replaces the line under the header while a check runs.
func (s *session) status(message string) {
	if s.terminal {
		fmt.Print("\r\033[K  " + tui.Dim(message))
	}
}

// compile builds every artifact of an exercise that still has TODOs.
func compile(ex *catalog.Exercise, cat *catalog.Catalog) error {
	module, err := build.BuildWithVariablesQuiet(ex, nil)
	if err != nil {
		return err
	}
	if _, err := build.BuildCourseAgent(ex, cat, module); err != nil {
		return err
	}
	_, err = build.BuildServer(ex, cat)
	return err
}

func isTerminal(file *os.File) bool {
	info, err := file.Stat()
	return err == nil && info.Mode()&os.ModeCharDevice != 0
}

// readKeys delivers single key presses from the terminal. Without a terminal,
// watching still works and no key arrives. pause hands the terminal to a child
// (such as a pager) in its normal cooked mode, then takes it back.
//
// The reader blocks in poll(2) on both the terminal and a self-pipe, so pause
// can interrupt it at any time by writing one byte to the pipe. Raw mode is set
// through the termios ioctl rather than a stty subprocess.
func readKeys() (keys <-chan byte, pause func(run func()), restore func()) {
	noPause := func(run func()) { run() }
	fd := int(os.Stdin.Fd())
	cooked, err := unix.IoctlGetTermios(fd, unix.TCGETS)
	if err != nil {
		return nil, noPause, func() {}
	}
	raw := *cooked
	raw.Lflag &^= unix.ICANON | unix.ECHO
	raw.Cc[unix.VMIN] = 1
	raw.Cc[unix.VTIME] = 0
	setCooked := func() { _ = unix.IoctlSetTermios(fd, unix.TCSETS, cooked) }
	setRaw := func() { _ = unix.IoctlSetTermios(fd, unix.TCSETS, &raw) }
	if err := unix.IoctlSetTermios(fd, unix.TCSETS, &raw); err != nil {
		return nil, noPause, func() {}
	}
	// Self-pipe: pause writes one byte to wake the reader's poll.
	var wake [2]int
	if err := unix.Pipe(wake[:]); err != nil {
		setCooked()
		return nil, noPause, func() {}
	}
	pressed := make(chan byte)
	parked := make(chan struct{})
	resume := make(chan struct{})
	go func() {
		buffer := make([]byte, 1)
		fds := []unix.PollFd{
			{Fd: int32(fd), Events: unix.POLLIN},
			{Fd: int32(wake[0]), Events: unix.POLLIN},
		}
		for {
			fds[0].Revents, fds[1].Revents = 0, 0
			if _, err := unix.Poll(fds, -1); err != nil {
				if err == unix.EINTR {
					continue
				}
				return
			}
			if fds[1].Revents&unix.POLLIN != 0 {
				_, _ = unix.Read(wake[0], buffer) // drain the wake byte and park
				parked <- struct{}{}
				<-resume
				continue
			}
			if fds[0].Revents&unix.POLLIN != 0 {
				if n, _ := unix.Read(fd, buffer); n == 1 {
					pressed <- buffer[0]
				}
			}
		}
	}()
	pause = func(run func()) {
		_, _ = unix.Write(wake[1], []byte{0})
		// Wait for the reader to park, draining a key it may have read first.
		for parking := true; parking; {
			select {
			case <-parked:
				parking = false
			case <-pressed:
			}
		}
		setCooked() // the child reads keys in normal cooked mode
		run()
		setRaw()
		resume <- struct{}{}
	}
	return pressed, pause, setCooked
}
