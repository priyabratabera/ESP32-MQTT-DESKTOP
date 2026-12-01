import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { SecretBoxService } from '../common/secret-box.service';
import { Device, DeviceStatus } from '../devices/device.entity';
import { SaveDeviceConnectionDto, TestConnectionDto, UpdateDeviceConnectionDto } from './dto/mqtt-connection.dto';
import { MqttConnection } from './mqtt-connection.entity';
import { MqttManagerService } from './mqtt-manager.service';

@Injectable()
export class MqttConnectionsService {
  constructor(
    @InjectRepository(MqttConnection) private readonly repo: Repository<MqttConnection>,
    private readonly ds: DataSource,
    private readonly secrets: SecretBoxService,
    private readonly manager: MqttManagerService,
  ) {}

  /** API shape: never includes the password, only whether one is stored. */
  private present(c: MqttConnection & { passwordEnc?: string | null }) {
    const { passwordEnc, device, ...rest } = c;
    return {
      ...rest,
      hasPassword: !!passwordEnc,
      device: { id: device.id, hardwareId: device.hardwareId, name: device.name, type: device.type, location: device.location, zone: device.zone, status: device.status, lastSeenAt: device.lastSeenAt },
      live: this.manager.info(c.id) ?? null,
    };
  }

  private query() {
    return this.repo.createQueryBuilder('c').addSelect('c.passwordEnc').leftJoinAndSelect('c.device', 'device');
  }

  async list() {
    const rows = await this.query().orderBy('c.createdAt', 'ASC').getMany();
    return rows.map((r) => this.present(r));
  }

  async get(id: string) {
    const row = await this.query().where('c.id = :id', { id }).getOne();
    if (!row) throw new NotFoundException('Connection not found');
    return this.present(row);
  }

  async create(dto: SaveDeviceConnectionDto) {
    const id = await this.ds.transaction(async (tx) => {
      if (await tx.getRepository(Device).exist({ where: { hardwareId: dto.deviceId } })) {
        throw new ConflictException(`A device with ID ${dto.deviceId} already exists`);
      }
      const device = await tx.getRepository(Device).save(
        tx.getRepository(Device).create({
          hardwareId: dto.deviceId,
          name: dto.deviceName,
          type: dto.deviceType,
          location: dto.location || '',
          zone: dto.zone || 'Default',
          status: DeviceStatus.OFFLINE,
        }),
      );
      const conn = await tx.getRepository(MqttConnection).save(
        tx.getRepository(MqttConnection).create({
          ...this.brokerColumns(dto),
          deviceId: device.id,
          name: dto.name,
          topics: dto.topics,
          qos: dto.qos,
          commandTopic: dto.commandTopic ?? null,
          enabled: dto.enabled ?? true,
          passwordEnc: dto.password ? this.secrets.encrypt(dto.password) : null,
        }),
      );
      return conn.id;
    });
    await this.manager.start(id);
    return this.get(id);
  }

  async update(id: string, dto: UpdateDeviceConnectionDto) {
    const existing = await this.repo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Connection not found');

    await this.ds.transaction(async (tx) => {
      const devRepo = tx.getRepository(Device);
      if (dto.deviceId && dto.deviceId !== existing.device.hardwareId) {
        if (await devRepo.exist({ where: { hardwareId: dto.deviceId } })) {
          throw new ConflictException(`A device with ID ${dto.deviceId} already exists`);
        }
      }
      await devRepo.update(
        { id: existing.deviceId },
        {
          ...(dto.deviceId !== undefined && { hardwareId: dto.deviceId }),
          ...(dto.deviceName !== undefined && { name: dto.deviceName }),
          ...(dto.deviceType !== undefined && { type: dto.deviceType }),
          ...(dto.location !== undefined && { location: dto.location }),
          ...(dto.zone !== undefined && { zone: dto.zone || 'Default' }),
        },
      );
      const patch: Partial<MqttConnection> = {
        ...this.brokerColumns(dto),
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.topics !== undefined && { topics: dto.topics }),
        ...(dto.qos !== undefined && { qos: dto.qos }),
        ...(dto.commandTopic !== undefined && { commandTopic: dto.commandTopic }),
        ...(dto.enabled !== undefined && { enabled: dto.enabled }),
      };
      // undefined = keep stored password, "" = clear, otherwise replace
      if (dto.password !== undefined) patch.passwordEnc = dto.password ? this.secrets.encrypt(dto.password) : null;
      await tx.getRepository(MqttConnection).update({ id }, patch);
    });
    await this.manager.start(id);
    return this.get(id);
  }

  async setEnabled(id: string, enabled: boolean) {
    const res = await this.repo.update({ id }, { enabled });
    if (!res.affected) throw new NotFoundException('Connection not found');
    await this.manager.start(id);
    return this.get(id);
  }

  /** Removes the device, its connection, readings and alerts. */
  async remove(id: string) {
    const existing = await this.repo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Connection not found');
    await this.manager.stop(id);
    await this.ds.getRepository(Device).delete({ id: existing.deviceId });
    return { deleted: true };
  }

  async test(dto: TestConnectionDto) {
    let password = dto.password;
    if (!password && dto.connectionId) {
      const stored = await this.repo.createQueryBuilder('c').addSelect('c.passwordEnc').where('c.id = :id', { id: dto.connectionId }).getOne();
      password = stored?.passwordEnc ? this.secrets.decrypt(stored.passwordEnc) : undefined;
    }
    return this.manager.test(dto, password);
  }

  private brokerColumns(dto: Partial<SaveDeviceConnectionDto>): Partial<MqttConnection> {
    const out: Partial<MqttConnection> = {};
    const keys = ['protocol', 'host', 'port', 'path', 'clientId', 'username', 'rejectUnauthorized', 'certificateMode', 'caCert', 'alpn', 'mqttVersion', 'connectTimeoutSec', 'keepAliveSec', 'autoReconnect', 'reconnectPeriodMs'] as const;
    for (const k of keys) if (dto[k] !== undefined) (out as Record<string, unknown>)[k] = dto[k] === '' ? null : dto[k];
    if (out.certificateMode === 'ca_signed') out.caCert = null;
    return out;
  }
}
