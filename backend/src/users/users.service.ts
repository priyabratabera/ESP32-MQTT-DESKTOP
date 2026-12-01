import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { User, UserRole } from './user.entity';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly repo: Repository<User>) {}

  findByUsernameWithPassword(username: string) {
    return this.repo
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('LOWER(u.username) = LOWER(:username)', { username })
      .getOne();
  }

  findById(id: string) {
    return this.repo.findOne({ where: { id } });
  }

  count() {
    return this.repo.count();
  }

  async create(input: { username: string; password: string; fullName: string; email?: string; role: UserRole }) {
    const passwordHash = await bcrypt.hash(input.password, 12);
    return this.repo.save(
      this.repo.create({
        username: input.username,
        fullName: input.fullName,
        email: input.email,
        role: input.role,
        passwordHash,
      }),
    );
  }

  async touchLogin(id: string) {
    await this.repo.update({ id }, { lastLoginAt: new Date() });
  }
}
