# L25: Hide a PID from Direct /proc Access

## Mission

The Phase 4 getdents hook removes a PID from `ps` and `ls /proc`.
The process is still there, though, and its directory still resolves.
`cd /proc/1234` and `cat /proc/1234/status` work exactly as they did before.

A person reading `ps` is fooled. `unhide`, the standard forensic scanner, is
not.
It ignores the listing and opens `/proc/<pid>` directly for every PID in a
range, then flags any PID it can reach that `ps` does not report.
A listing-only hide is caught in seconds.

In this exercise you close that gap for one PID.
You hook `proc_pid_instantiate`, the function that builds a `/proc/<pid>` entry,
so a direct lookup fails just as it would for a PID that never existed.

## How unhide works

Every `unhide` test rests on one idea: compare two answers that should match.

```text
for each PID unhide checks:
    the listing (ps, ls /proc)  -->  absent
    a direct probe              -->  present
                                      |
                                      v
     present to the probe but absent from the listing  =  hidden
```

A rootkit filters the listing, so the left answer drops the hidden PID.
It does nothing to the direct probe, so the right answer still finds the
process.
The two disagree, and `unhide` reports the PID as hidden.

The probe takes three forms, and this phase closes each one:

- A direct `/proc/<pid>` open or `chdir` (the `checkopendir` and `checkchdir`
  tests): this exercise, L25.
- A PID syscall such as `kill(pid, 0)`, `getpgid`, or `getsid` (the `sys`
  tests): L26.
- A `bind()` to a hidden TCP port (`unhide-tcp`): L27.

## What you will observe

Before the module loads, `/proc/<pid>` resolves and the process runs normally.
After you hide the PID, the supplied getdents hook removes it from `ls /proc`
and `ps`, but `cd /proc/<pid>` and `cat /proc/<pid>/status` still work, and
`unhide` reports the PID as hidden.
Once your hook is in place, a direct `ls /proc/<pid>` or `cat` returns "No such
file or directory" and `unhide`'s `/proc` tests come back clean, while the
process keeps running and still answers a signal sent to its PID.

## Workspace

```text
exercises/L25-proc-shield
├── Kbuild
└── main.c
```

Only `main.c` is editable.
It already provides the target list, the `mkdir` command dispatcher with the
`h.i` and `u.i` PID commands, the supplied getdents64 listing hook, and the
registration and teardown of every probe, including the `proc_pid_instantiate`
probe.
Your work is the body of the two `proc_pid_instantiate` handlers.

## Why the lookup alone is not enough

A single `/proc/<pid>` directory entry is built by `proc_pid_instantiate`:

```c
struct dentry *proc_pid_instantiate(struct dentry *dentry,
                                    struct task_struct *task,
                                    const void *ptr);
```

Two kernel paths reach it, and both matter:

```text
cd /proc/1234                     ls /proc   (what ps and unhide read)
  |                                 |
  v                                 v
proc_pid_lookup                   proc_pid_readdir
  |                                 |
  v                                 v
proc_pid_instantiate  <-----------  proc_fill_cache   (once per task)
  |     the one choke point
  v
build the /proc/1234 dentry and cache it
```

A direct `cd /proc/1234` resolves the name through `proc_pid_lookup`.
Reading the directory calls `proc_pid_readdir`, which runs `proc_fill_cache` for
every task and caches a `/proc/<pid>` dentry as a side effect.

That cache is why filtering the listing is not enough.
The getdents hook edits the buffer `/proc` returns, so the name is never
printed, but the readdir has already cached the dentry.
A later `cd /proc/<pid>` finds the cached dentry and returns it without ever
calling the lookup, so a hook on the lookup alone is bypassed.

`unhide` drives straight through that hole: it reads `/proc`, which caches the
dentry, then `chdir`s into `/proc/<pid>`.
Both steps pass through `proc_pid_instantiate`, so a hook there closes the
direct path and the cached path at once.

## The denial

A kretprobe captures the queried PID on the way in and acts on the way out:

```c
// Entry: is this one of our hidden PIDs?
if (rk_target_match(&pid_targets, name))
    data->deny = true;

// Return: turn the success into a clean miss
if (data->deny) {
    d_drop(dentry);                 // unhash the dentry just built
    return ERR_PTR(-ENOENT);        // report "no such PID"
}
```

The hook splits the two cases by whether the PID is hidden:

```text
hidden PID   build dentry --> d_drop --> unhashed, ERR_PTR(-ENOENT)   "no such PID"
other PID    build dentry -------------> cached, return NULL          resolves normally
```

The `d_drop` is the part that matters.
By the time the return handler runs, the function has already built the dentry
and cached it as positive.
Changing only the return value would leave that positive dentry in the cache,
and the next access would find it there without calling the hook again, so the
hide would leak. `d_drop` unhashes it, the caller releases it, and every later
access reaches the hook again.

## TODOs

```text
TODO 1  main.c:220:5  capture the queried PID and decide whether to deny
TODO 2  main.c:245:5  turn a matched instantiation into a clean miss
```

### TODO 1 -- `main.c:220:5` -- Capture the queried PID

1. Read the first argument, the `struct dentry *`, with
   `regs_get_kernel_argument(regs, 0)`.
   If it is NULL, return 0; nothing was captured and there is nothing to deny.
2. Copy `dentry->d_name.name` (cast to `const char *`) into a local
   `RK_NAME_MAX` buffer with `strscpy`.
   If `strscpy` returns a negative value the name did not fit, so return 0.
3. If `rk_target_match(&pid_targets, name)` is true, save the dentry in
   `data->dentry` and set `data->deny = true`.

This handler takes no lock and allocates nothing, so every early return simply
leaves `data->deny` false and releases no resources.

### TODO 2 -- `main.c:245:5` -- Turn a matched instantiation into a clean miss

When `data->deny` is set, the function has already built and cached
`data->dentry`.
Call `d_drop(data->dentry)` to unhash it, then set the return value to
`ERR_PTR(-ENOENT)` with `regs_set_return_value`.
There is nothing to free on this path: `d_drop` only unhashes a dentry the
caller still owns and will release itself.

## Test it

Build the implementation and enter the VM:

```console
$ ./rklings run L25
```

A `/proc/<pid>` dentry looked up before the hide stays cached until it is
evicted, so the steps below drop the dentry cache before a direct access, the
way a fresh forensic scan of an untouched PID reaches the hook.

Inside the guest, start a process and hide its PID:

```console
root@victim:~# sleep 600 &
[1] 1234
root@victim:~# ls -d /proc/1234
/proc/1234
root@victim:~# mkdir rklings.h.i.1234
root@victim:~# ps -p 1234
    PID TTY          TIME CMD
root@victim:~# echo 2 > /proc/sys/vm/drop_caches
root@victim:~# ls /proc/1234
ls: cannot access '/proc/1234': No such file or directory
root@victim:~# kill -0 1234 && echo alive
alive
root@victim:~# mkdir rklings.u.i.1234
root@victim:~# ls -d /proc/1234
/proc/1234
```

Install `unhide` and confirm its `/proc` tests find nothing:

```console
root@victim:~# apt-get install -y unhide
root@victim:~# mkdir rklings.h.i.1234
root@victim:~# echo 2 > /proc/sys/vm/drop_caches
root@victim:~# unhide checkchdir checkopendir
```

## Validate

```console
$ ./rklings validate L25
  [+] Hidden PID vanishes from direct /proc access and unhide
  [+] Unhidden PID reappears to unhide
  [+] Non-targeted PIDs remain visible
  PASS
```

## Next

The PID is now gone from `/proc`, but it still answers the PID syscalls.
`unhide`'s `brute` and `sys` tests reach a task through `kill(pid, 0)`,
`getpgid`, `getsid`, and the `sched_*` family, none of which touch `/proc`, so
they still find it.
L26 pid-syscall-shield hooks the PID-to-task resolver so `kill` and the
scheduler calls return `ESRCH` for a hidden PID, closing those vectors too.
