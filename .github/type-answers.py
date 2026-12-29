"""Runs the install script at a terminal: types a wrong port, the right one, and Enter for everything else."""

import os
import pty
import sys

script, port = sys.argv[1:]
answers = [b"abc\n", port.encode() + b"\n"]

process, terminal = pty.fork()
if process == 0:
    # As with `curl … | sh`, the script itself is on the standard input.
    os.dup2(os.open(script, os.O_RDONLY), 0)
    os.execvp("sh", ["sh"])

seen = b""
while True:
    try:
        part = os.read(terminal, 4096)
    except OSError:
        break
    if not part:
        break
    sys.stdout.buffer.write(part)
    seen += part
    # Every question ends like this.
    if seen.endswith((b"]: ", b"?: ")):
        os.write(terminal, answers.pop(0) if answers else b"\n")
        seen = b""
_, status = os.waitpid(process, 0)
sys.exit(os.waitstatus_to_exitcode(status))
