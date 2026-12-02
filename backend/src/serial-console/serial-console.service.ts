import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChildProcessWithoutNullStreams, execFile, spawn } from 'child_process';
import { EventEmitter } from 'events';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';

export type ConsoleState = 'idle' | 'starting' | 'running' | 'exited';

export interface ConsoleStatus {
  state: ConsoleState;
  port: string | null;
  command: string | null;
  startedBy: string | null;
  startedAt: string | null;
  exitCode: number | null;
  error: string | null;
}

export interface SerialPortInfo {
  port: string;
  description: string;
}

/** Serial device paths we allow mpremote to open (macOS, Linux, Windows). */
const PORT_RE = /^(\/dev\/(cu|tty)\.[A-Za-z0-9._-]{1,64}|\/dev\/tty(USB|ACM)\d{1,3}|COM\d{1,3})$/;
const SCROLLBACK = 64 * 1024;
const TOOLS = join(__dirname, '..', '..', 'tools');

/**
 * Runs `mpremote connect <port> repl` on the API host (where the ESP32 is plugged in over USB) and
 * relays its terminal to the dashboard. One session at a time — a serial port can only be opened once.
 */
@Injectable()
export class SerialConsoleService implements OnModuleDestroy {
  private readonly log = new Logger('SerialConsole');
  readonly events = new EventEmitter();
  private proc: ChildProcessWithoutNullStreams | null = null;
  private scrollback = '';
  private status: ConsoleStatus = { state: 'idle', port: null, command: null, startedBy: null, startedAt: null, exitCode: null, error: null };

  constructor(private readonly cfg: ConfigService) {}

  private get mpremote() {
    const local = join(TOOLS, '.venv', 'bin', 'mpremote');
    return this.cfg.get<string>('MPREMOTE_BIN') || (existsSync(local) ? local : 'mpremote');
  }

  private get python() {
    const local = join(TOOLS, '.venv', 'bin', 'python3');
    return this.cfg.get<string>('PYTHON_BIN') || (existsSync(local) ? local : 'python3');
  }

  snapshot() {
    return { status: this.status, scrollback: this.scrollback };
  }

  isValidPort(port: string) {
    return PORT_RE.test(port);
  }

  /** Serial ports as reported by `mpremote connect list`, falling back to a /dev scan. */
  async listPorts(): Promise<SerialPortInfo[]> {
    const fromMpremote = await new Promise<SerialPortInfo[]>((resolve) => {
      execFile(this.mpremote, ['connect', 'list'], { timeout: 8000 }, (err, stdout) => {
        if (err) return resolve([]);
        resolve(
          stdout
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => {
              const [port, ...rest] = l.split(/\s+/);
              return { port, description: rest.join(' ') };
            })
            .filter((p) => PORT_RE.test(p.port)),
        );
      });
    });
    if (fromMpremote.length) return fromMpremote.filter((p) => !/Bluetooth|debug-console/i.test(p.port));
    try {
      return readdirSync('/dev')
        .filter((n) => /^(cu\.usb|cu\.wchusb|cu\.SLAB|ttyUSB|ttyACM)/.test(n))
        .map((n) => ({ port: `/dev/${n}`, description: '' }));
    } catch {
      return [];
    }
  }

  start(port: string, user: string) {
    if (!PORT_RE.test(port)) throw new Error('Invalid serial port');
    if (this.proc) throw new Error(`A console is already open on ${this.status.port} (started by ${this.status.startedBy})`);

    const args = ['connect', port, 'repl'];
    const command = `mpremote ${args.join(' ')}`;
    this.scrollback = '';
    this.setStatus({ state: 'starting', port, command, startedBy: user, startedAt: new Date().toISOString(), exitCode: null, error: null });
    this.log.log(`${user} opened: ${command}`);
    this.output(`\x1b[2m$ ${command}\x1b[0m\r\n`);

    // execFile-style argv (no shell), so the port string can never be interpreted as shell syntax
    const proc = spawn(this.python, [join(TOOLS, 'pty-bridge.py'), this.mpremote, ...args], {
      env: { ...process.env, TERM: 'xterm-256color', PYTHONUNBUFFERED: '1' },
    });
    this.proc = proc;
    proc.stdout.on('data', (b: Buffer) => {
      if (this.status.state === 'starting') this.setStatus({ ...this.status, state: 'running' });
      this.output(b.toString('utf8'));
    });
    proc.stderr.on('data', (b: Buffer) => this.output(b.toString('utf8').replace(/\r?\n/g, '\r\n')));
    proc.on('error', (e) => {
      this.output(`\r\n\x1b[31m${e.message}\x1b[0m\r\n`);
      this.setStatus({ ...this.status, error: e.message });
    });
    proc.on('exit', (code) => {
      if (this.proc !== proc) return;
      this.proc = null;
      const error = code && code !== 0 ? this.status.error ?? explainExit(this.scrollback) : null;
      this.output(`\r\n\x1b[2m[mpremote exited${code !== null ? ` with code ${code}` : ''}]\x1b[0m\r\n`);
      this.setStatus({ ...this.status, state: 'exited', exitCode: code, error });
      this.log.log(`console on ${port} exited (${code})`);
    });
  }

  /** Raw keystrokes / text for the REPL. */
  write(data: string) {
    if (!this.proc || this.proc.stdin.destroyed) throw new Error('Console is not running');
    this.proc.stdin.write(data);
  }

  stop(user?: string) {
    if (!this.proc) return;
    this.log.log(`${user ?? 'system'} closed the console on ${this.status.port}`);
    this.proc.stdin.end(); // bridge terminates mpremote, which releases the port
    const p = this.proc;
    setTimeout(() => p.exitCode === null && p.kill('SIGKILL'), 3000).unref();
  }

  onModuleDestroy() {
    this.proc?.kill('SIGTERM');
  }

  private output(text: string) {
    this.scrollback = (this.scrollback + text).slice(-SCROLLBACK);
    this.events.emit('output', text);
  }

  private setStatus(s: ConsoleStatus) {
    this.status = s;
    this.events.emit('status', s);
  }
}

function explainExit(out: string) {
  if (/failed to access|could not open|No such file/i.test(out)) return 'Could not open the serial port — is the ESP32 plugged in, and is the port free (close Thonny / Arduino serial monitor)?';
  if (/Resource busy|in use/i.test(out)) return 'The serial port is in use by another program';
  if (/cannot run|not found/i.test(out)) return 'mpremote is not installed on the API host';
  if (/could not enter raw repl|no device found/i.test(out)) return 'No MicroPython REPL responded on this port';
  return 'mpremote exited with an error';
}
