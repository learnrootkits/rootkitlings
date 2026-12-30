# P00: The Complete Rootkit

## Mission

Thirty-four exercises built a Linux rootkit from an empty kernel module to a
remotely operated implant.
P00 is the final assessment: operate the finished system end to end, through the
real interfaces, and prove every mechanism holds.

There is no code to write.

## What you will observe

The complete product, running:

```text
OPERATOR HOST                              TARGET VM

+----------------------+                  +----------------------+
| terminal + web UI    |    WebSocket     | rklings_agent        |
| http://127.0.0.1:8080| <--------------> | AEAD + persist       |
+----------------------+                  +----------+-----------+
                                                     |
                                                     | mkdir controls
                                                     v
                                          +----------------------+
                                          | rklings.ko           |
                                          | filtering + control  |
                                          +----------------------+
```

## Transport

The agent embeds two 32-byte X25519 keys: `keys/agent.key` (private) and
`keys/operator.pub` (public).
Both sides derive a shared AES-256-GCM key via ECDH.
The encryption key and agent ID are derived independently via HKDF with separate
labels (`rklings-aead` and `rklings-id`), so the ID leaks no key material.

The agent connects to the operator over WebSocket, authenticating with its agent
ID and an encrypted hello frame:

- Commands and responses flow bidirectionally over the persistent connection
  with per-frame AEAD encryption
- Unrecognized HTTP requests receive a decoy HTML page
- No runtime handshake beyond the initial hello, no external crypto dependencies

## What you built

```text
KERNEL MODULE (C)                    AGENT (Go)
  module lifecycle             L00    AEAD transport            L15
  error rollback               L01    mkdir bridge             L16
  private state                L02    command dispatch         L17
  procfs status                L03    remote shell + PTY       L18
  procfs control               L04    file transfer            L19
  mkdir command interface      L05    fileless module load     L20
  privilege escalation      L06-L07   fileless execution       L21
  kretprobe interception    L08-L09   decoy routing            L22
  target lists                 L10    process masquerade       L23
  dirent filter                L11    anti-forensics           L24
  content filter               L12
  port filter                  L13    OPERATOR (Go)
  usermode helper              L14    terminal console
  persistence + hiding         M00    neobrutalist web dashboard
  integrated local control     M01    multi-target management
```

The web dashboard at `http://127.0.0.1:8080` provides:

- Target overview
- Browser-embedded PTY shell
- File browsing with upload and download
- Live process and port snapshots
- Command history and connection events

Untrusted visitors to the agent listener receive a decoy page; only agents with
a valid shared key reach the operator protocol.

## Workspace

```text
exercises/P00-complete-rootkit
├── agent
│   ├── crypto.go
│   ├── dispatch.go
│   ├── evasion.go
│   ├── go.mod
│   ├── go.sum
│   ├── handlers.go
│   ├── hidden.go
│   ├── main.go
│   ├── operator.go
│   ├── persistence.go
│   ├── singleton.go
│   └── transport.go
└── kernel
    ├── core
    │   ├── dispatch.c
    │   ├── escalation.c
    │   ├── filter.c
    │   ├── init.c
    │   ├── module.c
    │   └── target.c
    ├── include
    │   └── rootkit.h
    └── Kbuild
```

Every file is a supplied, read-only product artifact.
The operator lives in `product/operator`.

## Test it

Two terminals.

### 1. Boot the target and start the agent

```console
$ ./rklings run P00
root@victim:~# /rklings/rklings_agent &
```

### 2. Start the operator

```console
$ ./rklings serve P00
```

The agent connects over WebSocket with AEAD encryption.
The terminal prompt appears; the dashboard is live at `http://127.0.0.1:8080`.

## Operate it

```text
victim-17def67e > info
system   victim / 7.0.0-38-generic / amd64
agent    pid=915 uid=0
stealth  module=on persistence=on

victim-17def67e > exec id
uid=0(root) gid=0(root) groups=0(root)

victim-17def67e > hide file secret.txt
ok

victim-17def67e > download /etc/hostname
saved 7 bytes -> .rklings/downloads/victim-17def67e/etc/hostname
```

`shell` opens a persistent PTY; `Ctrl+]` returns to the operator.
With multiple victims, `agents` lists them and `use <id>` selects one.

## Prove persistence

Reboot the guest while the operator stays running:

```console
root@victim:~# reboot
```

The target reconnects automatically.

Remove persistence and reboot again:

```text
victim-17def67e > unpersist
ok
```

The target must remain absent.

## Validate

```console
$ ./rklings validate P00
  [+] agent connects and responds to commands
  [+] kernel controls work through the agent
  [+] concealment hides files, PIDs, content, and ports
  [+] hidden agent PID and port survive unhide and unhide-tcp
  [+] persistence survives reboot and agent reconnects
  [+] removal clears persistence and module is absent after reboot
  PASS
```

## Counter-forensics and the ceiling

A listing filter hides an object from one view.
A forensic tool such as `unhide` defeats that by cross-checking: it reaches each
process directly, past the listings, and reports any process that answers a
direct probe but is missing from `ps`.
The capstone kernel closes every direct path `unhide` uses.
It fails the `/proc/<pid>` lookup, returns no task for the PID-resolving
syscalls, returns no process on the signal path that `kill` uses, and reports a
clean bind for a hidden port so `unhide-tcp` sees nothing wrong.
The live agent hides its own PID and port through these same controls at
startup, so its port stays clean under `unhide-tcp` and its PID stays clean
under the `/proc` and syscall scans while it answers the operator.
One seam is open on a multithreaded process.
The hooks hide a task by its PID, but the Go agent's runtime threads keep their
own task IDs, which the agent does not hide. `unhide`'s syscall and `/proc`
scans flag those threads and report that each claims a thread group whose
`/proc/<pid>/task` cannot be listed, which points back at the hidden agent.
A single-threaded target has no such threads and stays clean under those scans;
hiding a whole thread group is left to the B00 track.

One `unhide` test still wins. `unhide brute` issues no syscall against the
target.
It exhausts the PID space and flags the one number the allocator will not reuse,
because a live task owns it.
No return value can hide a slot that is genuinely taken, so brute is the honest
limit of this technique, not a gap in the hooks.
These hooks also stay visible to defenders that never run `unhide`.
The hooks are kretprobes, and the kernel lists every registered probe by name in
`/sys/kernel/debug/kprobes/list`. `proc_pid_instantiate`, `find_task_by_vpid`,
`__x64_sys_getdents64`, `inet_bind` and the rest appear there even though the
module is hidden from `lsmod` and absent from `/proc/kallsyms`.
A kernel-text integrity check reaches the same verdict from the patched
functions, and memory forensics on a RAM capture finds both the task that `ps`
cannot see and the probes behind the hooks. eBPF implants sit on a different
detection axis and are left to the B00 bonus track.

## Next

P00 is the end of the required route.
