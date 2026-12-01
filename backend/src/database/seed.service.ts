import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '../users/user.entity';
import { UsersService } from '../users/users.service';

/** First-boot bootstrap: creates the administrator account when the users table is empty. */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(private readonly cfg: ConfigService, private readonly users: UsersService) {}

  async onApplicationBootstrap() {
    if ((await this.users.count()) > 0) return;
    await this.users.create({
      username: this.cfg.get('ADMIN_USERNAME', 'admin'),
      password: this.cfg.getOrThrow('ADMIN_PASSWORD'),
      fullName: 'System Administrator',
      email: this.cfg.get<string>('ADMIN_EMAIL') || undefined,
      role: UserRole.ADMIN,
    });
    this.logger.log('Created administrator account');
  }
}
