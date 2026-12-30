# L27: Hold a Hidden TCP Port Against the unhide-tcp Bind Probe

## Mission

L13 taught you to hide a listening port from `netstat` by trimming the
`/proc/net/tcp` table through a `tcp4_seq_show` hook.
A port also appears in `ss`, which reads the socket tables over netlink, so a
supplied `inet_sk_diag_fill` hook trims it there too.
After both, the port shows in neither listing.

That is not enough to fool `unhide-tcp`, which does not trust the listing.
It walks every TCP port and tries to `bind()` a fresh socket to it.
A port that a real listener holds answers that bind with `EADDRINUSE`, and
`unhide-tcp` cross-checks that answer against `ss`.
A port that is in use but absent from `ss` is the exact contradiction it reports
as a hidden port.

Hiding the port from the listing is what turns it into that contradiction.
Your job is to close the contradiction.
A probing `bind()` on a hidden port must observe success, so `unhide-tcp` sees
the port as free and never flags it.

## What you will observe

With only the listing hooks, port 9876 is gone from `ss`, but `unhide-tcp` still
reports `Found Hidden port that not appears in ss: 9876`.
Once your bind hook is in place, the probing bind reads the port as free,
`unhide-tcp` comes back clean, and the real listener keeps accepting clients the
whole time.
The control at the end of the check connects to the port while it is invisible,
which proves the listener was alive all along.

## Workspace

```text
exercises/L27-bind-shield
├── Kbuild
└── main.c
```

Only `main.c` is editable.
It already provides the target list, the `mkdir` command dispatcher, the
supplied `tcp4_seq_show` and `tcp6_seq_show` listing hooks, the supplied
`inet_sk_diag_fill` hook that hides the port from `ss`, and the registration and
teardown of every probe, including the new one.
Your work is the body of the two handlers on `inet_bind`.

## Why the listing hooks are not enough

`ss` and `netstat` read a listing, and the listing hooks edit it. `unhide-tcp`
reaches the port directly instead, through the bind path:

```text
ss / netstat                         unhide-tcp
  |                                    |
  v                                    v
inet_sk_diag_fill / tcp4_seq_show    bind() on a fresh socket
  |  (listing filters: a hidden        |
  |   port is trimmed from the row)    v
  v                                  inet_bind
(port absent from the listing)         |  real listener holds the port,
                                       |  so the bind returns -EADDRINUSE
                                       v
                                 "in use, but not in ss" -> flagged as hidden
```

The listing hooks make the port absent from `ss`.
That absence, next to a bind that still fails, is the tell.
To remove the tell you have to answer the bind as well.

## The hook

`inet_bind` is the AF_INET bind handler the `bind()` syscall reaches:

```c
int inet_bind(struct socket *sock, struct sockaddr *uaddr, int addr_len);
```

The entry handler reads the requested port out of the address argument and
decides whether this bind targets one of your hidden ports.
The return handler turns a matched bind into a success by overwriting its return
value with 0:

```c
// Entry: is this a bind to one of our hidden ports?
if (rk_port_is_target(ntohs(addr->sin_port)))
    data->hide = true;

// Return: 0 makes the probing caller read the port as free
if (data->hide)
    regs_set_return_value(regs, 0);
```

Nothing in the kernel's port table changes.
The probing socket never claimed the port, so the real listener keeps it and
keeps accepting clients.
The hook only rewrites the value the probing caller reads back.

`bind()` is called system-wide, for every process that opens a socket.
Arm the lie only when the requested port is one of yours.
Every other bind must return its real result, or you break binding for the whole
system, and a held port that you never hid would start to look free.

## TODOs

```text
TODO 1  main.c  read the requested port in the bind hook and decide to lie
TODO 2  main.c  turn a matched bind into a success
```

### TODO 1 -- bind entry

1. Read the second argument, the bind address, with
   `regs_get_kernel_argument(regs, 1)`, and cast it to `struct sockaddr_in *`.
   If it is NULL or its `sin_family` is not `AF_INET`, return 0. This bind is
   not an IPv4 bind you care about, and there is nothing captured to release.
2. Turn `addr->sin_port` into host byte order with `ntohs()`.
   If `rk_port_is_target()` of that port is true, set `data->hide = true`.

This handler takes no lock and allocates nothing, so every early return releases
nothing.

### TODO 2 -- bind return

When `data->hide` is set, call `regs_set_return_value(regs, 0)` so `inet_bind`
returns 0 and the probing caller reads the port as free.
When it is not set, leave the real return value alone.

## Test it

Build the implementation and enter the VM:

```console
$ ./rklings run L27
```

Inside the guest, start a listener and hide its port:

```console
root@victim:~# ip link set lo up
root@victim:~# nc -l -p 9876 &
root@victim:~# ss -ltn | grep 9876
LISTEN 0 1 0.0.0.0:9876 0.0.0.0:*
root@victim:~# mkdir rklings.h.p.9876
root@victim:~# ss -ltn | grep 9876
```

Install `unhide-tcp` and watch it go from a catch to clean:

```console
root@victim:~# apt-get install -y unhide
root@victim:~# unhide-tcp
```

The listener is still there.
Unhide the port and it appears again:

```console
root@victim:~# mkdir rklings.u.p.9876
root@victim:~# ss -ltn | grep 9876
LISTEN 0 1 0.0.0.0:9876 0.0.0.0:*
```

## Validate

```console
$ ./rklings validate L27
  [+] Hidden port holds against the unhide-tcp bind probe
  [+] Unhidden port reappears to ss and unhide-tcp
  [+] Non-targeted ports bind and probe normally
  PASS
```

## Next

The port is now gone from the listings and holds against a bind probe, and the
PID hooks from L25 and L26 do the same for a process.
Each one is a single capability in its own module.
M03 Ghost and P00 fold the process and port hooks into one implant and face
`unhide`'s `brute` scan, the one vector these hooks cannot close. `brute` infers
a live PID from the gap it leaves in the allocation sequence without ever
probing it, so P00 names it as the honest ceiling of lookup-layer concealment
rather than claiming to beat it.
