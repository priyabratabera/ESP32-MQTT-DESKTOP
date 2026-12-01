import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { MqttManagerService } from '../mqtt/mqtt-manager.service';

const ROOM = 'authenticated';

/**
 * Real-time push to dashboards (Socket.IO namespace /live).
 * Clients authenticate with a 60-second "socket ticket" JWT obtained via the Next.js BFF,
 * so the long-lived session token never leaves its httpOnly cookie.
 */
@WebSocketGateway({ namespace: '/live' })
export class LiveGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(LiveGateway.name);
  @WebSocketServer() server!: Namespace;

  constructor(private readonly jwt: JwtService, private readonly manager: MqttManagerService) {}

  afterInit() {
    this.manager.events.on('state', (s) => this.server.to(ROOM).emit('mqtt:state', s));
    this.manager.events.on('message', (m) => this.server.to(ROOM).emit('mqtt:message', m));
    this.manager.events.on('removed', (r) => this.server.to(ROOM).emit('mqtt:removed', r));
  }

  async handleConnection(socket: Socket) {
    try {
      const token = socket.handshake.auth?.token;
      const payload = await this.jwt.verifyAsync<{ typ?: string; username?: string }>(String(token ?? ''));
      if (payload.typ !== 'socket') throw new Error('wrong token type');
      await socket.join(ROOM);
      socket.emit('snapshot', this.manager.snapshot());
    } catch {
      socket.emit('auth_error', { message: 'Unauthorized' });
      socket.disconnect(true);
    }
  }
}
