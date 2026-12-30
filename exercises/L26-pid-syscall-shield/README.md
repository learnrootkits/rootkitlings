# L26: Hide a PID from the PID-Targeting Syscalls

## Mission

L25 closed the `/proc` hole.
A hidden PID no longer shows up in `ps`, and a direct `cd /proc/<pid>` or
`cat /proc/<pid>/status` now fails the way it would for a PID that was never
there.

That is not enough to fool `unhide`.
Several syscalls take a PID and act on the process behind it without ever
touching `/proc`. `kill(pid, 0)` asks whether a PID exists. `getpgid`, `getsid`,
and the `sched_get*` family read attributes of the process a PID names.
Each one resolves the PID number to a task in the kernel, and each one still
finds your hidden process, so `unhide`'s `sys` tests flag it in seconds.

Your job is to close that resolution for a hidden PID, so every one of these
calls answers "no such process" the same way it would for a dead PID.

## What you will observe

After L25, a hidden PID is gone from `/proc` but still answers `kill -0`, and
`unhide`'s `sys` tests still catch it.
Once your hooks are in place, `kill -0 <pid>` returns `ESRCH`, the scheduler
calls on that PID fail the same way, and `unhide`'s `sys` tests come back clean.
The process keeps running the whole time.
It is not dead, only unreachable by its PID number, which the control at the end
of the check proves by unhiding the PID and watching it answer again.

## Workspace

```text
exercises/L26-pid-syscall-shield
├── Kbuild
└── main.c
```

Only `main.c` is editable.
It already provides the target list, the `mkdir` command dispatcher, the
supplied getdents64 listing hook, the `proc_pid_instantiate` hook carried from
L25, and the registration and teardown of every probe, including the two new
ones.
Your work is the body of the four handlers on `find_task_by_vpid` and
`pid_task`.

## Why one probe is not enough

The obvious target is the function that turns a PID number into a task:

```c
struct task_struct *find_task_by_vpid(pid_t vnr);
```

`getpriority`, `getpgid`, `getsid`, and the `sched_get*` family all resolve
their PID argument here, so a kretprobe that returns NULL for a hidden PID makes
every one of those calls report `ESRCH`.

But `kill` does not call `find_task_by_vpid`.
It resolves its target one layer lower, at:

```c
struct task_struct *pid_task(struct pid *pid, enum pid_type type);
```

`find_task_by_vpid` wraps `find_task_by_pid_ns`, which calls `pid_task`, and all
three live in `kernel/pid.c`.
The compiler inlines `pid_task` into its in-file callers, so a probe placed on
`pid_task` never sees the `get*` and `sched_*` lookups, and a probe on
`find_task_by_vpid` never sees `kill`, which reaches `pid_task` from another
file.

```text
getpgid / getsid / sched_get*          kill(pid, 0)
  |                                      |
  v                                      v
find_task_by_vpid                      pid_task(pid, PIDTYPE_PID)
  |  (inlines find_task_by_pid_ns          ^
  |   and pid_task, so a pid_task          |  reached from outside kernel/pid.c,
  |   probe never sees this path)          |  so a probe here does see it
  v                                        |
pid_task  --------------------------------+
```

So the PID-syscall vector needs two probes, not one.
One on `find_task_by_vpid` for the `get*` and `sched_*` family, and one on
`pid_task` for `kill`.

## The denial

Both hooks follow the same shape as the L25 `/proc` hook.
The entry handler reads the lookup's argument and decides whether this is one of
our hidden PIDs.
The return handler turns a matched lookup into a miss by overwriting the return
value with NULL:

```c
// Entry: is this one of our hidden PIDs?
if (rk_pid_is_target(vnr))
    data->deny = true;

// Return: a NULL task makes the syscall report ESRCH
if (data->deny)
    regs_set_return_value(regs, 0);
```

Both functions are called system-wide, for every process, many times a second.
Arm the denial only when the queried PID is one of yours.
Every other lookup must return the real task, or you break PID resolution for
the whole system.

The `pid_task` hook has one extra decision.
A `struct pid` carries links for several roles (`PIDTYPE_PID`, `PIDTYPE_PGID`,
`PIDTYPE_SID`). `kill(pid, 0)` asks for `PIDTYPE_PID`, so deny only that type.
Denying the others would hide the PID from process-group and session machinery
it is not the target of.
Use `pid_vnr(pid)` to turn the `struct pid` back into the PID number the caller
passed, then match that number against the target list.

## TODOs

```text
TODO 1  main.c  capture the queried PID in the resolver hook and decide to deny
TODO 2  main.c  turn a matched find_task_by_vpid lookup into a NULL
TODO 3  main.c  capture the PID in the signal hook, gated on PIDTYPE_PID
TODO 4  main.c  turn a matched pid_task resolution into a NULL
```

### TODO 1 -- resolver entry

1. Read the first argument, the queried `pid_t`, with
   `regs_get_kernel_argument(regs, 0)` and store it in `vnr`.
2. If `rk_pid_is_target(vnr)` is true, set `data->deny = true`.

This handler takes no lock and allocates nothing, so every early return releases
nothing.

### TODO 2 -- resolver return

When `data->deny` is set, call `regs_set_return_value(regs, 0)` so
`find_task_by_vpid` returns NULL and the syscall reports `ESRCH`.
When it is not set, leave the real return value alone.

### TODO 3 -- signal entry

1. Read the second argument, the `enum pid_type`, with
   `regs_get_kernel_argument(regs, 1)`.
   If it is not `PIDTYPE_PID`, return 0 and leave this resolution alone.
2. Read the first argument, the `struct pid *`, with
   `regs_get_kernel_argument(regs, 0)`.
   If it is NULL, return 0.
3. If `rk_pid_is_target(pid_vnr(pid))` is true, set `data->deny = true`.

Like the resolver entry, this handler holds no lock and allocates nothing, so
every early return releases nothing.

### TODO 4 -- signal return

When `data->deny` is set, call `regs_set_return_value(regs, 0)` so `pid_task`
returns NULL and `kill(pid, 0)` reports `ESRCH`.
When it is not set, leave the real return value alone.

## Test it

Build the implementation and enter the VM:

```console
$ ./rklings run L26
```

Inside the guest, start a process and hide its PID:

```console
root@victim:~# sleep 600 &
[1] 1234
root@victim:~# kill -0 1234 && echo alive
alive
root@victim:~# mkdir rklings.h.i.1234
root@victim:~# kill -0 1234
bash: kill: (1234) - No such process
```

Install `unhide` and watch its `sys` tests go from a catch to clean:

```console
root@victim:~# apt-get install -y unhide
root@victim:~# unhide sys
```

The hidden process is still running.
Unhide it and it answers again:

```console
root@victim:~# mkdir rklings.u.i.1234
root@victim:~# kill -0 1234 && echo alive
alive
```

## Validate

```console
$ ./rklings validate L26
  [+] Hidden PID vanishes from kill and the scheduler syscalls
  [+] Unhidden PID answers the PID syscalls again
  [+] Non-targeted PIDs still answer the PID syscalls
  PASS
```

## Next

The process is now gone from `/proc` and from the PID syscalls, but a hidden
listening port still answers a direct probe. `unhide-tcp` binds each port to see
which are taken, so one you hid from the listing but still hold stands out.
L27 bind-shield closes that vector, and then M03 and P00 fold the process and
port hooks into one implant that faces `unhide`'s `brute` scan.
