package vm

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWaitSSHStopsWhenCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	start := time.Now()
	err := (&VM{sshPort: 1, user: "root"}).waitSSH(ctx, time.Minute)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("waitSSH() = %v, want context.Canceled", err)
	}
	if elapsed := time.Since(start); elapsed > 5*time.Second {
		t.Fatalf("waitSSH() took %s after cancellation", elapsed)
	}
}

// fakeCommands puts shell scripts first in PATH.
func fakeCommands(t *testing.T, scripts map[string]string) {
	t.Helper()
	dir := t.TempDir()
	for name, body := range scripts {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("#!/bin/sh\n"+body+"\n"), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func TestGuestConnectionsTimeOut(t *testing.T) {
	log := filepath.Join(t.TempDir(), "args")
	record := `echo "$0 $*" >> ` + log
	fakeCommands(t, map[string]string{"ssh": record, "scp": record})
	v := &VM{sshPort: 1, user: "root"}
	if _, err := v.SSH("true"); err != nil {
		t.Fatal(err)
	}
	if _, err := v.SSHAs("student", "true"); err != nil {
		t.Fatal(err)
	}
	if err := v.SCP("a", "b"); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(strings.TrimSpace(string(data)), "\n") {
		for _, option := range []string{"ConnectTimeout=", "ServerAliveInterval=", "ServerAliveCountMax="} {
			if !strings.Contains(line, option) {
				t.Errorf("%q lacks %s", line, option)
			}
		}
	}
}

func TestRebootStopsWhenClosed(t *testing.T) {
	fakeCommands(t, map[string]string{"ssh": "echo same-boot-id"})
	v := &VM{sshPort: 1, user: "root", closed: make(chan struct{})}
	result := make(chan error, 1)
	go func() { result <- v.Reboot(time.Minute) }()
	time.Sleep(50 * time.Millisecond)
	if err := v.Close(); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-result:
		if err == nil {
			t.Fatal("Reboot() succeeded on a closed guest")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Reboot() kept waiting for a closed guest")
	}
}
