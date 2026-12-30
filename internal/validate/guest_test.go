package validate

import (
	"errors"
	"sync/atomic"
	"testing"
)

func alwaysAlive(*Guest) bool { return true }

func countingBoot(boots *atomic.Int32) func() (*Guest, error) {
	return func() (*Guest, error) {
		boots.Add(1)
		return &Guest{}, nil
	}
}

func mustTake(t *testing.T, slot *GuestSlot) *Guest {
	t.Helper()
	guest, err := slot.Take()
	if err != nil || guest == nil {
		t.Fatalf("Take() = %v, %v", guest, err)
	}
	return guest
}

func TestSlotUsesEachGuestOnce(t *testing.T) {
	var boots atomic.Int32
	slot := NewGuestSlot(countingBoot(&boots), alwaysAlive)
	slot.Prepare()
	if first, second := mustTake(t, slot), mustTake(t, slot); first == second {
		t.Fatal("Take() returned the same guest twice")
	}
	if got := boots.Load(); got != 2 {
		t.Fatalf("booted %d guests, want 2", got)
	}
}

func TestSlotPrepareIsIdempotent(t *testing.T) {
	var boots atomic.Int32
	slot := NewGuestSlot(countingBoot(&boots), alwaysAlive)
	slot.Prepare()
	slot.Prepare()
	mustTake(t, slot)
	if got := boots.Load(); got != 1 {
		t.Fatalf("booted %d guests, want 1", got)
	}
}

func TestSlotReplacesDeadGuest(t *testing.T) {
	var boots atomic.Int32
	var dead *Guest
	slot := NewGuestSlot(countingBoot(&boots), func(guest *Guest) bool {
		dead = guest
		return false
	})
	slot.Prepare()
	if guest := mustTake(t, slot); guest == dead {
		t.Fatal("Take() returned the dead guest")
	}
	if got := boots.Load(); got != 2 {
		t.Fatalf("booted %d guests, want 2", got)
	}
}

func TestSlotReplacesFailedBoot(t *testing.T) {
	var boots atomic.Int32
	slot := NewGuestSlot(func() (*Guest, error) {
		if boots.Add(1) == 1 {
			return nil, errors.New("boot failed")
		}
		return &Guest{}, nil
	}, alwaysAlive)
	slot.Prepare()
	mustTake(t, slot)
}
