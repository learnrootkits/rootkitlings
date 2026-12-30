<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
    <img alt="Rootkitlings: 35 exercises, rustlings style" src="assets/banner-light.png">
  </picture>
</h1>

Build a Linux kernel rootkit one mechanism at a time.

A rootkit is software that keeps privileged access to a computer and hides that
it's there.
You start with an empty kernel module.
By the end, it gives root, survives a reboot, hides files, processes and ports,
answers a remote operator over an encrypted connection, and holds up when someone
comes looking for it.

After the seventh exercise, `mkdir` gives you root:

```console
student@victim:~$ id
uid=1000(student) gid=1000(student) groups=1000(student)
student@victim:~$ mkdir rklings.e
student@victim:~$ id
uid=0(root) gid=0(root) groups=0(root)
```

You don't need to know the kernel.
Everything runs in a virtual machine that is thrown away, and nothing is loaded
into your own kernel.

## Get started

You need:

- Linux or macOS on x86-64 (on Windows, use WSL2 with Ubuntu)
- Go 1.27 or newer
- Docker or Podman
- QEMU 8.0 or newer

```console
$ git clone https://github.com/learnrootkits/rootkitlings
$ cd rootkitlings
$ go build -o rklings ./cmd/rklings
$ ./rklings setup
```

`setup` checks your computer, downloads the virtual machine images and generates
keys.

Then start, and keep it running while you work:

```console
$ ./rklings

  rootkitlings  ────────────────────────  0/35

  L00  Build, load, and unload a kernel module
  exercises/L00-kernel-module/README.md   checked in 2.3 s

  [ ] Your turn

  Kbuild:1   TODO 1: build rklings.ko from core/main.o only
  core/main.c:8   TODO 2: log "rklings: loaded" and return success
  core/main.c:14   TODO 3: log "rklings: unloaded"
  core/main.c:17   TODO 4: register both lifecycle callbacks

  save check   r check again   l list   d read   q quit
```

1. **Read** the README of the exercise it shows.
2. **Edit** the files in your own editor, and complete the TODOs.
3. **Save.** Your code is compiled, and the TODOs that are left are listed.

When no TODO is left, saving tests your code in a clean virtual machine.
If it passes, press `n` for the next exercise.

These commands are useful along the way:

| Command                  | What it does                                |
| ------------------------ | ------------------------------------------- |
| `./rklings run L00`      | Starts a virtual machine to try your module |
| `./rklings validate L00` | Tests your code in a clean virtual machine  |
| `./rklings solution L00` | Shows the reference solution                |
| `./rklings reset L00`    | Restores the original files                 |
| `./rklings help`         | Lists every command                         |

## The exercises

| Exercises      | What you build                                         |
| -------------- | ------------------------------------------------------ |
| [L00] to [L04] | A kernel module that you control through `/proc`       |
| [L05] to [L07] | A `mkdir` command that gives a process root            |
| [L08] to [L09] | Your own `mkdir` hook, with several commands           |
| [M00]          | A module that survives a reboot and hides from `lsmod` |
| [L10] to [L13] | Hidden files, processes, lines of text and ports       |
| [M01]          | **Milestone:** a complete local rootkit                |
| [D00]          | A deployment through a real vulnerability              |
| [L14] to [L16] | A Go agent with an encrypted connection                |
| [L17] to [L19] | Remote commands, a remote shell and file transfer      |
| [M02]          | **Milestone:** a complete remote operator              |
| [L20] to [L24] | Fileless loading, a decoy site and cleaned traces      |
| [L25] to [L27] | Hidden PIDs and ports that hold against the tools that hunt them |
| [M03]          | **Milestone:** all of it, deployed together            |
| [P00]          | The final test of the complete rootkit                 |

You can also read them on [rootkitlings.com](https://rootkitlings.com).

## How the rootkit works

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/arch-dark.svg">
    <img
      alt="How the rootkit works: operator, Go agent, rklings.ko module"
      src="assets/arch-light.svg"
      width="720"
    />
  </picture>
</p>

The kernel module never uses the network.
The agent turns each command for the module into a `mkdir` call, and the module
intercepts it.

## Inspirations

The exercises write these techniques from scratch, and the originals are worth
reading alongside them:

- [Diamorphine](https://github.com/m0nad/Diamorphine) by m0nad: control through
  signals, and hidden modules and processes
- [Reptile](https://github.com/f0rb1dd3n/Reptile) by f0rb1dd3n: a port-knocking
  backdoor and network hiding
- [PumaKit](https://www.elastic.co/security-labs/declawing-pumakit), analyzed by
  Elastic Security Labs: commands through `rmdir`, and syscall hooks
- [research-rootkit](https://github.com/NoviceLive/research-rootkit) by
  NoviceLive: documented demos of rootkit techniques

## License

Only use these techniques on computers that you own or have permission to test.

Rootkitlings is free software under the GNU General Public License, version 2 or
later.
The full text is in [LICENSE](LICENSE).
Files marked `SPDX-License-Identifier: GPL-2.0`, such as the kernel modules, use
version 2 only, like the Linux kernel.

One file isn't ours: `copy_fail_exp.py` in D00 is the
[Copy Fail exploit](https://github.com/theori-io/copy-fail-CVE-2026-31431)
published by Theori.
It keeps its authors' terms.

[L00]: exercises/L00-kernel-module/README.md
[L04]: exercises/L04-proc-control/README.md
[L05]: exercises/L05-mkdir-command/README.md
[L07]: exercises/L07-process-root/README.md
[L08]: exercises/L08-mkdir-hook/README.md
[L09]: exercises/L09-command-routing/README.md
[M00]: exercises/M00-persistence-stealth/README.md
[L10]: exercises/L10-hide-targets/README.md
[L13]: exercises/L13-port-filter/README.md
[M01]: exercises/M01-local-control/README.md
[D00]: exercises/D00-deploy/README.md
[L14]: exercises/L14-usermode-helper/README.md
[L16]: exercises/L16-mkdir-bridge/README.md
[L17]: exercises/L17-command-dispatch/README.md
[L19]: exercises/L19-file-transfer/README.md
[M02]: exercises/M02-remote-control/README.md
[L20]: exercises/L20-fileless-module/README.md
[L24]: exercises/L24-anti-forensics/README.md
[L25]: exercises/L25-proc-shield/README.md
[L27]: exercises/L27-bind-shield/README.md
[M03]: exercises/M03-ghost/README.md
[P00]: exercises/P00-complete-rootkit/README.md
