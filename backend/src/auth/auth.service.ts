import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { UsersService } from '../users/users.service';

@Injectable()
export class AuthService {
  constructor(private readonly users: UsersService, private readonly jwt: JwtService) {}

  async login(username: string, password: string) {
    const user = await this.users.findByUsernameWithPassword(username.trim());
    // Always run a bcrypt compare to keep response timing uniform.
    const hash = user?.passwordHash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
    const ok = await bcrypt.compare(password, hash);
    if (!user || !ok || !user.isActive) {
      throw new UnauthorizedException('Invalid username or password');
    }
    await this.users.touchLogin(user.id);
    const payload = { sub: user.id, username: user.username, role: user.role };
    const accessToken = await this.jwt.signAsync(payload);
    const decoded = this.jwt.decode(accessToken) as { exp: number };
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresAt: new Date(decoded.exp * 1000).toISOString(),
      user: { id: user.id, username: user.username, fullName: user.fullName, email: user.email, role: user.role },
    };
  }

  /** Short-lived ticket used only to authenticate the Socket.IO connection. */
  async socketTicket(user: { sub: string; username: string; role: string }) {
    const ticket = await this.jwt.signAsync({ sub: user.sub, username: user.username, role: user.role, typ: 'socket' }, { expiresIn: '60s' });
    return { ticket, expiresIn: 60 };
  }
}
