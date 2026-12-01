import { Controller, DefaultValuePipe, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { ALERT_RULES, AlertsService } from './alerts.service';

@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  list(
    @Query('status', new DefaultValuePipe('active')) status: string,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ) {
    return this.alerts.list(status === 'all' ? 'all' : 'active', Math.min(Math.max(limit, 1), 500));
  }

  @Get('rules')
  rules() {
    return ALERT_RULES;
  }

  @Patch(':id/acknowledge')
  ack(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.alerts.acknowledge(id, user.username);
  }
}
