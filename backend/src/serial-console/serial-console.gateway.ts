import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { SerialConsoleService } from './serial-console.service';

const ROOM = 'serial-admins';
const IDLE_CLOSE_MS = 60_000;
const MAX_INPUT = 8192;

type Ack = (r: { ok: boolean; error?: string }) => void;

/**
 * Socket.IO namespace /serial — the browser side of the mpremote REPL. Admins only (role from the
 * 60 s socket ticket). Every admin connected sees the same session. The session is closed
 * automatically a minute after the last viewer leaves so the serial port is not held forever.
 */
@WebSocketGateway({ namespace: '/serial' })
export class SerialConsoleGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(SerialConsoleGateway.name);
  @WebSocketServer() server!: Namespace;
  private idleTimer: NodeJS.Timeout | null = null;

  constructor(private readonly jwt: JwtService, private readonly consoleSvc: SerialConsoleService) {}

  afterInit() {
    this.consoleSvc.events.on('output', (text: string) => this.server.to(ROOM).emit('output', text));
    this.consoleSvc.events.on('status', (s) => this.server.to(ROOM).emit('status', s));
  }

  async handleConnection(socket: Socket) {
    try {
      const p = await this.jwt.verifyAsync<{ typ?: string; username?: string; role?: string }>(String(socket.handshake.auth?.token ?? ''));
      if (p.typ !== 'socket') throw new Error('wrong token type');
      if (p.role !== 'admin') {
        socket.emit('auth_error', { message: 'Only administrators can use the device console' });
        return socket.disconnect(true);
      }
      socket.data.username = p.username;
      await socket.join(ROOM);
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.idleTimer = null;
      socket.emit('snapshot', this.consoleSvc.snapshot());
    } catch {
      socket.emit('auth_error', { message: 'Unauthorized' });
      socket.disconnect(true);
    }
  }

  async handleDisconnect() {
    const viewers = (await this.server.in(ROOM).fetchSockets()).length;
    if (viewers === 0 && !this.idleTimer) {
      this.idleTimer = setTimeout(() => {
        this.idleTimer = null;
        this.consoleSvc.stop('idle timeout');
      }, IDLE_CLOSE_MS);
    }
  }

  @SubscribeMessage('open')
  open(socket: Socket, body: { port?: string }, ack?: Ack) {
    return this.guard(socket, ack, () => this.consoleSvc.start(String(body?.port ?? ''), socket.data.username));
  }

  @SubscribeMessage('input')
  input(socket: Socket, data: string, ack?: Ack) {
    return this.guard(socket, ack, () => {
      if (typeof data !== 'string' || data.length > MAX_INPUT) throw new Error('Invalid input');
      this.consoleSvc.write(data);
    });
  }

  @SubscribeMessage('close')
  close(socket: Socket, _body: unknown, ack?: Ack) {
    return this.guard(socket, ack, () => this.consoleSvc.stop(socket.data.username));
  }

  private guard(socket: Socket, ack: Ack | undefined, fn: () => void) {
    if (!socket.rooms.has(ROOM)) return ack?.({ ok: false, error: 'Unauthorized' });
    try {
      fn();
      ack?.({ ok: true });
    } catch (e) {
      ack?.({ ok: false, error: (e as Error).message });
    }
  }
}
