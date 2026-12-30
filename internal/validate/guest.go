package validate

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/learnrootkits/rootkitlings/internal/catalog"
	"github.com/learnrootkits/rootkitlings/internal/project"
	"github.com/learnrootkits/rootkitlings/internal/setup"
	"github.com/learnrootkits/rootkitlings/internal/tui"
	"github.com/learnrootkits/rootkitlings/internal/vm"
)

// Guest is a disposable VM and the directory holding its overlay.
type Guest struct {
	*vm.VM
	dir string
}

// Close stops the VM and removes its files. It is safe to call more than once.
func (g *Guest) Close() error {
	var err error
	if g.VM != nil {
		err = g.VM.Close()
	}
	if removeErr := os.RemoveAll(g.dir); err == nil {
		err = removeErr
	}
	return err
}

// GuestImage returns the downloaded VM image that ex boots.
func GuestImage(ex *catalog.Exercise) (string, error) {
	name := setup.VMImageName
	if ex.Kind == "deployment" {
		name = setup.D00ImageName
	}
	dataDir, err := project.DataDir()
	if err != nil {
		return "", err
	}
	path := filepath.Join(dataDir, "cache", name)
	if _, err := os.Stat(path); err != nil {
		return "", fmt.Errorf("VM image not found at %s, run \"rklings setup\" first", path)
	}
	return path, nil
}

// BootGuest starts a clean guest for ex. Cancelling ctx closes it, even while
// it is still booting.
func BootGuest(ctx context.Context, ex *catalog.Exercise) (*Guest, error) {
	image, err := GuestImage(ex)
	if err != nil {
		return nil, err
	}
	dir, err := project.TempDir("validate-")
	if err != nil {
		return nil, fmt.Errorf("temp dir: %w", err)
	}
	deployment := ex.Kind == "deployment"
	var timeout time.Duration
	if deployment {
		timeout = 3 * time.Minute
	}
	// Always boot as root: SCP and insmod require it.
	machine, err := vm.Boot(vm.BootOpts{
		Context:     ctx,
		ImagePath:   image,
		OverlayDir:  dir,
		User:        "root",
		D00:         deployment,
		BootTimeout: timeout,
	})
	if err != nil {
		os.RemoveAll(dir)
		return nil, fmt.Errorf("VM boot failed: %w", err)
	}
	guest := &Guest{VM: machine, dir: dir}
	context.AfterFunc(ctx, func() { _ = guest.Close() })
	if deployment {
		tui.Info("waiting for D00 provisioning...")
		if err := guest.WaitD00(); err != nil {
			guest.Close()
			return nil, fmt.Errorf("D00 provisioning failed: %w", err)
		}
	}
	return guest, nil
}

// GuestSlot keeps one guest booted ahead of time. Each guest is used once.
type GuestSlot struct {
	boot  func() (*Guest, error)
	alive func(*Guest) bool

	mu      sync.Mutex
	pending *pendingGuest
}

type pendingGuest struct {
	done  chan struct{}
	guest *Guest
	err   error
}

// NewGuestSlot returns an empty slot. alive reports whether a guest that
// waited in the slot is still usable.
func NewGuestSlot(boot func() (*Guest, error), alive func(*Guest) bool) *GuestSlot {
	return &GuestSlot{boot: boot, alive: alive}
}

// Prepare boots a guest in the background when the slot is empty.
func (s *GuestSlot) Prepare() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pending != nil {
		return
	}
	pending := &pendingGuest{done: make(chan struct{})}
	s.pending = pending
	go func() {
		pending.guest, pending.err = s.boot()
		close(pending.done)
	}()
}

// wait empties the slot. It returns nil when no usable guest was prepared.
func (s *GuestSlot) wait() *Guest {
	s.mu.Lock()
	pending := s.pending
	s.pending = nil
	s.mu.Unlock()
	if pending == nil {
		return nil
	}
	<-pending.done
	if pending.err != nil {
		return nil
	}
	return pending.guest
}

// Take returns the prepared guest, or boots one when there is none. A guest can
// fail to boot, or die while it waits, for example when the host suspends. The
// caller must close the guest.
func (s *GuestSlot) Take() (*Guest, error) {
	if guest := s.wait(); guest != nil {
		if s.alive(guest) {
			return guest, nil
		}
		_ = guest.Close()
	}
	return s.boot()
}

// Close discards the prepared guest, waiting for a boot in progress.
func (s *GuestSlot) Close() {
	if guest := s.wait(); guest != nil {
		_ = guest.Close()
	}
}
