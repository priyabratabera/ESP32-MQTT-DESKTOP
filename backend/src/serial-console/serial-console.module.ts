import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SerialConsoleController } from './serial-console.controller';
import { SerialConsoleGateway } from './serial-console.gateway';
import { SerialConsoleService } from './serial-console.service';

@Module({
  imports: [AuthModule],
  controllers: [SerialConsoleController],
  providers: [SerialConsoleService, SerialConsoleGateway],
})
export class SerialConsoleModule {}
