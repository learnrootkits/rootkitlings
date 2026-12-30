# L06: Give the Calling Shell Root

## Mission

L05 recognizes a command name but only logs it.
Make `mkdir rklings.e` give root to the shell that ran it, create no directory,
and leave every other name an ordinary `mkdir`.

## What you will observe

```console
student@victim:~$ id
uid=1000(student) gid=1000(student) groups=1000(student)
student@victim:~$ mkdir rklings.e
student@victim:~$ id
uid=0(root) gid=0(root) groups=0(root)
student@victim:~$ ls rklings.e
```

The shell is now root, and `ls` finds no directory because the hook consumed the
request.
Any other name stays an ordinary directory and changes nothing:

```console
student@victim:~$ mkdir rklings.other
student@victim:~$ id
uid=1000(student) gid=1000(student) groups=1000(student)
student@victim:~$ ls -d rklings.other
rklings.other
```

## Workspace

```text
exercises/L06-shell-root
├── Kbuild
├── main.c
├── rklings_creds.h
└── rklings_hook.h
```

Only `main.c` is editable.
The supplied `rklings_hook.h` recognizes `rklings.e` and calls your callback,
and `rklings_creds.h` gives root to a process you name by PID.

## Escalate the parent, not the child

Credentials are the kernel state that records a process's user and group
identity, and giving a process root credentials makes later permission checks
treat it as root.
The shell does not run `mkdir` itself.
It forks a child that does, and that child is what enters the kernel:

```text
shell
PID 1200, UID 1000
    |
    └── starts mkdir
            PID 1234, UID 1000
                |
                └── enters the kernel
                        current = PID 1234
                        parent PID = 1200
                                |
                                └── give PID 1200 root credentials
    |
    ├── child exits
    └── shell continues as UID 0
```

Inside the hook, `current` is the `mkdir` child.
Escalating the child is useless, because it exits the moment `mkdir` returns.
Escalating its parent, `task_ppid_nr(current)`, leaves the interactive shell
running as root.

## TODOs

```text
TODO 1  main.c:11:2  elevate the parent shell for the exact command
```

### TODO 1 -- `main.c:11:2` -- Elevate the calling shell

The supplied hook calls you only for the exact `rklings.e` command.

1. Store `task_ppid_nr(current)` in a `pid_t parent_pid` (`pid_t` is the
   kernel's integer type for a process ID).
2. Pass it to `rk_escalate_pid`, and return that error if it fails; you
   allocated nothing, so there is nothing to free.
3. Log `rklings: escalated pid %d to root\n` with `parent_pid`.
4. Return `0`, so the command succeeds and no `rklings.e` directory is created.

## Test it

Build the exercise and open the student shell:

```console
$ ./rklings run L06
```

Inside the guest, run the commands from What you will observe.

## Validate

```console
$ ./rklings validate L06
  [+] Exact command gives its calling shell root credentials
  [+] Other names keep their normal behavior
  PASS
```

## Next

L06 always targets the parent shell.
L07 opens the credential helper and extends the command with an explicit PID, so
it can target another running process.
