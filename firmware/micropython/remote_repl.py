"""
Remote REPL over MQTT for MicroPython (ESP32) — runs code sent from the SensorOps dashboard.

The dashboard publishes to the device's command topic (e.g. smartsense/ESP32-001/commands):
    {"device_id": "ESP32-001", "command": "EXEC", "code": "21 * 2", "message_id": 848301, ...}
This module runs the code like the REPL does and publishes the reply to <base>/repl:
    {"device_id": "ESP32-001", "command": "EXEC", "message_id": 848301,
     "ok": true, "result": "42", "output": "", "error": null, "ms": 3}

Wiring (umqtt.simple / umqtt.robust), inside your existing MQTT callback:

    import remote_repl

    def on_message(topic, msg):
        if remote_repl.handle(client, DEVICE_ID, topic, msg):
            return                      # it was an EXEC command and has been answered
        ...                             # your other commands: TURN_ON / TURN_OFF / LEDs

    client.set_callback(on_message)
    client.subscribe(b"smartsense/ESP32-001/commands")

SECURITY: anyone who can publish to the command topic can run code on the device. Keep broker
authentication and topic ACLs strict (only the dashboard's user may publish to .../commands).
Code runs on the main loop: a long-running or blocking snippet pauses telemetry until it ends.
"""
import json
import sys
import time

try:
    import io
except ImportError:  # very old builds
    import uio as io

MAX_OUTPUT = 2000  # keep replies within the MQTT buffer (umqtt default ≈ several KB)
_ns = {"__name__": "__remote__"}  # persists between commands, like a REPL session


def _run(code):
    """Run `code`; returns (result_repr_or_None, printed_output, error_text_or_None)."""
    out = io.StringIO()

    def _print(*args, sep=" ", end="\n", file=None):
        if file is not None and file is not sys.stdout:
            return print(*args, sep=sep, end=end, file=file)
        out.write(sep.join(str(a) for a in args) + end)

    _ns["print"] = _print  # capture print() from the snippet and functions it defines
    try:
        try:
            value = eval(code, _ns)  # single expression → show its repr, like ">>> 21 * 2"
            return (None if value is None else repr(value)), out.getvalue(), None
        except SyntaxError:
            exec(code, _ns)  # statements / multi-line code
            return None, out.getvalue(), None
    except Exception as e:  # noqa: BLE001 — report everything back to the operator
        tb = io.StringIO()
        sys.print_exception(e, tb)
        return None, out.getvalue(), tb.getvalue()


def handle(client, device_id, topic, msg):
    """Return True if `msg` was an EXEC command (and a reply was published)."""
    try:
        req = json.loads(msg)
    except ValueError:
        return False
    if not isinstance(req, dict) or req.get("command") != "EXEC" or req.get("source") != "dashboard":
        return False
    if req.get("device_id") not in (None, device_id):
        return False

    started = time.ticks_ms()
    result, output, error = _run(req.get("code", ""))
    reply = {
        "device_id": device_id,
        "command": "EXEC",
        "message_id": req.get("message_id"),
        "ok": error is None,
        "result": result,
        "output": output[-MAX_OUTPUT:],
        "error": error[-MAX_OUTPUT:] if error else None,
        "ms": time.ticks_diff(time.ticks_ms(), started),
    }
    t = topic.decode() if isinstance(topic, bytes) else topic
    base = t.rsplit("/", 1)[0]  # smartsense/ESP32-001/commands → smartsense/ESP32-001
    client.publish(base + "/repl", json.dumps(reply))
    return True
