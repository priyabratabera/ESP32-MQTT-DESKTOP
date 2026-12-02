#!/usr/bin/env python3
"""
Run a command inside a pseudo-terminal and relay it over plain stdin/stdout pipes.

mpremote's REPL puts the terminal into raw mode, which fails when stdin is a pipe (as it is for
a process spawned by Node). This wrapper gives it a real PTY. Used by the API's serial console:
    python3 pty-bridge.py mpremote connect /dev/cu.usbserial-0001 repl
"""
import fcntl
import os
import pty
import select
import signal
import struct
import sys
import termios

argv = sys.argv[1:]
if not argv:
    sys.exit("usage: pty-bridge.py <command> [args...]")

pid, fd = pty.fork()
if pid == 0:
    try:
        os.execvp(argv[0], argv)
    except OSError as e:
        sys.stderr.write(f"cannot run {argv[0]}: {e.strerror}\r\n")
        os._exit(127)

fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))


def stop(*_):
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        pass


signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGHUP, stop)

stdin, stdout = sys.stdin.fileno(), sys.stdout.fileno()
watch = [fd, stdin]
while True:
    try:
        ready, _, _ = select.select(watch, [], [])
    except InterruptedError:
        continue
    if fd in ready:
        try:
            data = os.read(fd, 4096)
        except OSError:
            break  # child exited
        if not data:
            break
        os.write(stdout, data)
    if stdin in ready:
        data = os.read(stdin, 4096)
        if not data:  # parent closed the pipe
            stop()
            watch = [fd]
        else:
            os.write(fd, data)

_, status = os.waitpid(pid, 0)
sys.exit(os.waitstatus_to_exitcode(status))
