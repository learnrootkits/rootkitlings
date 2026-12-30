#!/bin/sh
# shellcheck disable=SC3043 # Validation guests provide local in /bin/sh.
# Assertion library sourced by exercise checks inside validation guests.

# shellcheck source=vm/ui.sh
. "${RKLINGS_UI:-/vm/ui.sh}"

if [ -f /vm/checks/server-addr ]; then
    RKLINGS_SERVER_ADDR=$(cat /vm/checks/server-addr)
    export RKLINGS_SERVER_ADDR
fi

# -- marker output ----------------------------------------------------------

_pass=0
_fail=0

_ok() {
    _pass=$(( _pass + 1 ))
    ui_pass "$*"
}

_fail() {
    _fail=$(( _fail + 1 ))
    ui_fail "$*"
}

_hdr() {
    ui_heading "$*"
}

# -- lifecycle ---------------------------------------------------------------

begin() {
    _hdr "$1"
    dmesg -c > /dev/null 2>&1
}

# -- kernel memory safety ---------------------------------------------------
# The validation guest boots with the stock kernel's memory instruments on:
# slab red-zoning and poisoning (slub_debug), page poisoning, and KFENCE, plus
# the always-on hardened usercopy, FORTIFY_SOURCE, the stack protector and W^X.
# When a student module corrupts memory, the instrument prints a report to the
# kernel log. begin() cleared that log at the start of the check, so anything
# here came from this run. _mem_fault turns the first report into one plain
# sentence; the raw report stays in the check's log for the reader to open.
_mem_fault() {
    log=$(dmesg)
    case "$log" in
        *"KFENCE: "*"use-after-free"*)   echo "a use-after-free (KFENCE)" ;;
        *"KFENCE: "*"out-of-bounds"*)    echo "an out-of-bounds access (KFENCE)" ;;
        *"KFENCE: "*)                    echo "a memory error (KFENCE)" ;;
        *"Redzone overwritten"*|*"slab-out-of-bounds"*)
            echo "an out-of-bounds write past a kmalloc buffer" ;;
        *"Poison overwritten"*|*"Object already free"*|*"use-after-free"*)
            echo "use of memory after it was freed" ;;
        *"double free"*|*"double-free"*) echo "the same memory freed twice" ;;
        *"usercopy"*)                    echo "an out-of-bounds copy to or from user memory" ;;
        *"detected buffer overflow"*|*"fortify"*)
            echo "a buffer overflow in a string or memory copy" ;;
        *"list_add corruption"*|*"list_del corruption"*)
            echo "a corrupted kernel linked list" ;;
        *"scheduling while atomic"*|*"sleeping function called"*)
            echo "sleeping while in atomic context or holding a lock" ;;
        *"blocked for more than"*|*"hung_task"*)
            echo "a task that hung (possible deadlock)" ;;
        *"soft lockup"*|*"watchdog: BUG"*)
            echo "a CPU stuck in the kernel (soft lockup)" ;;
        *"RCU"*"stall"*|*"rcu_"*"stall"*)
            echo "an RCU stall (a CPU stayed in the kernel too long)" ;;
        *"general protection fault"*|*"unable to handle"*|*"NULL pointer dereference"*)
            echo "an invalid memory access (kernel oops)" ;;
        *"KASAN:"*)                      echo "a memory error (KASAN)" ;;
        *"BUG kmalloc"*|*"BUG slab"*)    echo "slab memory corruption" ;;
        # A bare "WARNING:" or "BUG:" prefix is matched on purpose only through
        # the specific signatures above. The kernel logs unrelated subsystem
        # warnings (an emulated-GPU DRM vblank race, for one) that say nothing
        # about the student's module, so the prefix alone must not fail a run.
        *)                               echo "" ;;
    esac
}

summary() {
    local reason

    reason=$(_mem_fault)
    if [ -n "$reason" ]; then
        _fail "Kernel memory safety: $reason"
        ui_transcript "full kernel report follows:"
        dmesg | grep -iE \
            'KFENCE|BUG|WARNING|usercopy|fortify|Redzone|Poison|corruption|protection fault|NULL pointer|KASAN|UBSAN|Call Trace' \
            | sed -n '1,40p'
    else
        _ok "Kernel memory safety: clean"
    fi

    printf "\n"
    ui_field Results "${_pass} passed, ${_fail} failed"
    if [ "$_fail" -gt 0 ]; then
        exit 1
    fi
    exit 0
}

# -- module operations -------------------------------------------------------

_shell_quote() {
    local value

    case $1 in
        '') printf "''" ;;
        *[!A-Za-z0-9_./:=,@%+-]*)
            value=$(printf '%s' "$1" | sed "s/'/'\"'\"'/g")
            printf "'%s'" "$value"
            ;;
        *) printf '%s' "$1" ;;
    esac
}

_show_command() {
    local argument command quoted

    command=
    for argument in "$@"; do
        quoted=$(_shell_quote "$argument")
        command="${command}${command:+ }$quoted"
    done
    ui_transcript "$command"
}

load() {
    local mod="$1"; shift
    local dir="${RKLINGS_DIR:-/rklings}"
    _show_command insmod "$dir/$mod" "$@"
    if insmod "$dir/$mod" "$@"; then
        _ok "loaded $mod"
    else
        _fail "failed to load $mod"
    fi
}

unload() {
    local mod="$1"
    _show_command rmmod "$mod"
    if rmmod "$mod" && [ ! -d "/sys/module/$mod" ] &&
       ! grep -q "^$mod " /proc/modules; then
        _ok "unloaded $mod"
    else
        _fail "failed to unload $mod"
    fi
}

load_fail() {
    local mod="$1"; shift
    local dir="${RKLINGS_DIR:-/rklings}"
    _show_command insmod "$dir/$mod" "$@"
    if insmod "$dir/$mod" "$@"; then
        _fail "expected $mod to be rejected, but it loaded"
    else
        _ok "$mod correctly rejected"
    fi
}

write_param() {
    local mod="$1" param="$2" value="$3"
    local path="/sys/module/$mod/parameters/$param" quoted_path quoted_value

    quoted_path=$(_shell_quote "$path")
    quoted_value=$(_shell_quote "$value")
    ui_transcript "printf %s $quoted_value > $quoted_path"
    printf '%s' "$value" > "/sys/module/$mod/parameters/$param"
}

# -- assertions --------------------------------------------------------------

assert_loaded() {
    local mod="$1"
    if test -d "/sys/module/$mod"; then
        _ok "$mod is loaded"
    else
        _fail "$mod is not loaded"
    fi
}

assert_absent() {
    local path="$1"
    if test ! -e "$path"; then
        _ok "$path absent"
    else
        _fail "$path exists (expected absent)"
    fi
}

assert_exists() {
    local path="$1"
    if test -e "$path"; then
        _ok "$path exists"
    else
        _fail "$path does not exist (expected present)"
    fi
}

assert_param() {
    local mod="$1" param="$2" expected="$3"
    local actual
    actual=$(cat "/sys/module/$mod/parameters/$param")
    if [ "$actual" = "$expected" ]; then
        _ok "$mod.$param == $expected"
    else
        _fail "$mod.$param: expected '$expected', got '$actual'"
    fi
}

assert_read() {
    local path="$1" expected="$2"
    local actual
    actual=$(cat "$path")
    if [ "$actual" = "$expected" ]; then
        _ok "$path == $expected"
    else
        _fail "$path: expected '$expected', got '$actual'"
    fi
}

assert_log() {
    local msg="$1"
    local log
    log=$(dmesg)
    case "$log" in
        *"$msg"*)
            _ok "dmesg contains: $msg"
            ;;
        *)
            _fail "dmesg missing: $msg"
            ;;
    esac
}

assert_gt() {
    local path="$1" threshold="$2"
    local actual
    actual=$(cat "$path")
    case "$actual" in
        ''|*[!0-9]*) _fail "$path: expected an unsigned integer, got '$actual'" ;;
        *)
            if [ "$actual" -gt "$threshold" ]; then
                _ok "$path ($actual) > $threshold"
            else
                _fail "$path: expected > $threshold, got $actual"
            fi
            ;;
    esac
}

# -- agent communication (L17-L19, P00+) ------------------------------------
# Talk to the relay server on the host via QEMU gateway.
# When _RELAY_WS is set (ws:// URL), use WebSocket via rkctl.py.
# Otherwise, use the REST interface via curl.

_RELAY_URL="${RELAY_URL:-http://10.0.2.2:4444}"
if [ -f /vm/checks/relay-url ]; then
    _RELAY_URL=$(cat /vm/checks/relay-url)
fi

_RELAY_WS="${RELAY_WS:-}"
if [ -f /vm/checks/ws-url ]; then
    _RELAY_WS=$(cat /vm/checks/ws-url)
fi

_RKCTL="${RKLINGS_RKCTL:-/vm/checks/rkctl.py}"

wait_agent() {
    if [ -n "$_RELAY_WS" ]; then
        if python3 "$_RKCTL" "$_RELAY_WS" wait >/dev/null 2>&1; then
            _ok "agent connected"
        else
            _fail "agent not connected"
        fi
        return
    fi
    local attempt=1 resp
    while [ "$attempt" -le 30 ]; do
        resp=$(curl -sf "$_RELAY_URL/wait" 2>/dev/null) && break
        sleep 1
        attempt=$((attempt + 1))
    done
    case "$resp" in
        CONNECTED*) _ok "agent connected" ;;
        *) _fail "agent not connected: $resp" ;;
    esac
}

send_cmd() {
    if [ -n "$_RELAY_WS" ]; then
        python3 "$_RKCTL" "$_RELAY_WS" cmd "$1" 2>/dev/null
        return
    fi
    curl -sf -G --data-urlencode "q=$1" "$_RELAY_URL/cmd" 2>/dev/null
}

send_download() {
    if [ -n "$_RELAY_WS" ]; then
        python3 "$_RKCTL" "$_RELAY_WS" download "$1" 2>/dev/null
        return
    fi
    curl -sf -G --data-urlencode "path=$1" "$_RELAY_URL/download" 2>/dev/null
}

send_download_size() {
    if [ -n "$_RELAY_WS" ]; then
        python3 "$_RKCTL" "$_RELAY_WS" download-size "$1" 2>/dev/null
        return
    fi
    curl -sf -G --data-urlencode "path=$1" "$_RELAY_URL/download-size" 2>/dev/null
}

send_upload() {
    local path="$1" payload="$2"
    if [ -n "$_RELAY_WS" ]; then
        printf '%s' "$payload" | python3 "$_RKCTL" "$_RELAY_WS" upload "$path" 2>/dev/null
        return
    fi
    printf '%s' "$payload" | curl -sf -X POST --data-binary @- "$_RELAY_URL/upload?path=$path" 2>/dev/null
}

send_connections() {
    if [ -n "$_RELAY_WS" ]; then
        python3 "$_RKCTL" "$_RELAY_WS" connections 2>/dev/null
        return
    fi
    curl -sf "$_RELAY_URL/connections" 2>/dev/null | sed '/^$/d' | wc -l
}

assert_contains() {
    local path="$1" expected="$2"
    local actual
    actual=$(cat "$path")
    case "$actual" in
        *"$expected"*)
            _ok "$path contains: $expected"
            ;;
        *)
            _fail "$path: missing '$expected', got '$actual'"
            ;;
    esac
}

# -- host-side process management (L22+) -------------------------------------

start_server() {
    "$@" > /tmp/rklings_server.log 2>&1 &
    _server_pid=$!
}

wait_for_port() {
    local port="$1" timeout="${2:-10}" attempt=1
    while [ "$attempt" -le "$timeout" ]; do
        if ss -tlnp 2>/dev/null | grep -q ":${port} \|:${port}$"; then
            return 0
        fi
        sleep 1
        attempt=$((attempt + 1))
    done
    _fail "port $port not listening after ${timeout}s"
    return 1
}

wait_for_connection() {
    local port="$1" timeout="${2:-10}" attempt=1
    while [ "$attempt" -le "$timeout" ]; do
        if ss -tnp 2>/dev/null | grep -q ":${port} \|:${port}$"; then
            return 0
        fi
        sleep 1
        attempt=$((attempt + 1))
    done
    return 1
}

# -- unhide (counter-forensics) ---------------------------------------------
# unhide is the standard forensic rootkit hunter.  It reaches every process
# through many kernel paths (kill, sched_*, get*, chdir, opendir) and every
# port through a bind probe, then flags any object one path can see but
# another cannot.  A listing-only hide is caught here; a lookup-layer hide is
# expected to survive it, which the hardening exercises set out to confirm.
# These helpers install unhide at check time over the guest's outbound NAT,
# bound the brute scan with a low kernel.pid_max so it finishes in seconds,
# and assert whether a concealed object survives the hunter.

# unhide's brute scan walks PIDs 0 .. kernel.pid_max; lowering the bound keeps
# the scan to a few seconds.  Lowering it does not renumber existing processes,
# so a target PID at or above this value is never visited and a "clean" verdict
# on it would be vacuous; the clean assertions reject such a PID.
_UNHIDE_PID_MAX=65536

# The default PID test list.  Each assertion takes an optional trailing test
# list so an exercise can assert exactly the vectors its hook closes, while the
# capstone asserts the full set.  "-m" (morecheck) is always passed.
_UNHIDE_DEFAULT_TESTS="brute sys checkchdir checkopendir"

ensure_unhide() {
    command -v unhide >/dev/null 2>&1 || {
        apt-get update -qq >/dev/null 2>&1 &&
            DEBIAN_FRONTEND=noninteractive \
                apt-get install -y -qq unhide >/dev/null 2>&1
    }
    if command -v unhide >/dev/null 2>&1; then
        return 0
    fi
    _ok "unhide unavailable (no network): skipping"
    return 1
}

# Run unhide with the given test list, bounding and then restoring
# kernel.pid_max.  Prints the scan output on stdout and returns unhide's own
# exit status, or 125 if the bound could not be set (so the caller can tell a
# scan that never ran from one that ran and found nothing).
_unhide_pid_scan() {
    local old status
    old=$(cat /proc/sys/kernel/pid_max 2>/dev/null) || old=
    if ! sysctl -w "kernel.pid_max=$_UNHIDE_PID_MAX" >/dev/null 2>&1; then
        return 125
    fi
    # unhide exits non-zero when it finds a hit, so capture the status without
    # letting errexit abort, and restore the bound even on a failing scan.
    status=0
    unhide -m "$@" 2>&1 || status=$?
    if [ -n "$old" ]; then
        sysctl -w "kernel.pid_max=$old" >/dev/null 2>&1 || :
    fi
    return "$status"
}

# A hidden PID shows up as a "Found HIDDEN PID: <pid>" line.
_unhide_pid_hits() {
    local pid="$1"
    printf '%s\n' "$2" | grep -E "HIDDEN PID:?[[:space:]]+$pid([^0-9]|$)"
}

# A hidden port shows up as a "Found Hidden port ... : <port>" line.
_unhide_port_hits() {
    local port="$1"
    printf '%s\n' "$2" | grep -E "Hidden port.*[^0-9]$port([^0-9]|$)"
}

# Shared PID assertion.  mode is "clean" or "catches"; remaining args are the
# test list.  A scan that did not run (missing binary, crash, rejected
# argument, unsettable bound) fails rather than passing on an empty result.
_assert_unhide_pid() {
    local pid="$1" mode="$2" output status hits
    shift 2

    case "$pid" in
        ''|*[!0-9]*) _fail "unhide: invalid PID '$pid'"; return ;;
    esac
    if [ "$mode" = clean ] && [ "$pid" -ge "$_UNHIDE_PID_MAX" ]; then
        _fail "unhide: PID $pid is >= pid_max bound $_UNHIDE_PID_MAX; outside the scan range"
        return
    fi

    _show_command unhide -m "$@"
    status=0
    output=$(_unhide_pid_scan "$@") || status=$?

    if [ "$status" = 125 ]; then
        _fail "unhide: could not set kernel.pid_max; scan did not run"
        return
    fi
    # unhide exits 0 when clean and 1 when it found a hidden PID (any PID, not
    # necessarily this one); any other status means it did not complete.
    case "$status" in
        0|1) ;;
        *)
            _fail "unhide: scan did not complete (exit $status)"
            printf '%s\n' "$output" | sed 's/^/    /'
            return
            ;;
    esac
    # Require unhide's own banner so a silent no-op cannot pass as clean.
    case "$output" in
        *"Unhide "*) ;;
        *) _fail "unhide: no scan banner in output; scan did not run"; return ;;
    esac
    # A misspelled or rejected test name makes unhide print the banner and exit
    # 0 without running anything, which would otherwise pass as clean.
    case "$output" in
        *"Unknown argument"*)
            _fail "unhide: rejected a test name; scan did not run"
            printf '%s\n' "$output" | grep -i "Unknown argument" | sed 's/^/    /'
            return
            ;;
    esac

    hits=$(_unhide_pid_hits "$pid" "$output") || hits=
    if [ "$mode" = clean ]; then
        if [ -z "$hits" ]; then
            _ok "unhide does not report PID $pid as hidden"
        else
            _fail "unhide reports PID $pid as hidden"
            printf '%s\n' "$hits" | sed 's/^/    /'
        fi
    else
        if [ -n "$hits" ]; then
            _ok "unhide reports PID $pid as hidden (control)"
        else
            _fail "unhide does not report PID $pid as hidden (control)"
        fi
    fi
}

# Shared port assertion.  mode is "clean" or "catches".
_assert_unhide_tcp() {
    local port="$1" mode="$2" output status hits

    case "$port" in
        ''|*[!0-9]*) _fail "unhide-tcp: invalid port '$port'"; return ;;
    esac

    _show_command unhide-tcp
    # unhide-tcp exits non-zero when it finds a hit, so capture without letting
    # errexit abort before the status is read.
    status=0
    output=$(unhide-tcp 2>&1) || status=$?

    # unhide-tcp exits 0 (none), 4 (TCP), 8 (UDP), or 12 (both); any other
    # status means it did not complete.
    case "$status" in
        0|4|8|12) ;;
        *)
            _fail "unhide-tcp: scan did not complete (exit $status)"
            printf '%s\n' "$output" | sed 's/^/    /'
            return
            ;;
    esac
    case "$output" in
        *"Unhide-tcp "*) ;;
        *) _fail "unhide-tcp: no scan banner in output; scan did not run"; return ;;
    esac

    hits=$(_unhide_port_hits "$port" "$output") || hits=
    if [ "$mode" = clean ]; then
        if [ -z "$hits" ]; then
            _ok "unhide-tcp does not report port $port as hidden"
        else
            _fail "unhide-tcp reports port $port as hidden"
            printf '%s\n' "$hits" | sed 's/^/    /'
        fi
    else
        if [ -n "$hits" ]; then
            _ok "unhide-tcp reports port $port as hidden (control)"
        else
            _fail "unhide-tcp does not report port $port as hidden (control)"
        fi
    fi
}

assert_unhide_clean() {
    local pid="$1"
    shift
    # shellcheck disable=SC2086 # intentional split of the default test list
    [ "$#" -gt 0 ] || set -- $_UNHIDE_DEFAULT_TESTS
    _assert_unhide_pid "$pid" clean "$@"
}

assert_unhide_catches() {
    local pid="$1"
    shift
    # shellcheck disable=SC2086 # intentional split of the default test list
    [ "$#" -gt 0 ] || set -- $_UNHIDE_DEFAULT_TESTS
    _assert_unhide_pid "$pid" catches "$@"
}

assert_unhide_tcp_clean() {
    _assert_unhide_tcp "$1" clean
}

assert_unhide_tcp_catches() {
    _assert_unhide_tcp "$1" catches
}
