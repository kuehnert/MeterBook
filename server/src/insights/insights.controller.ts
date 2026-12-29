import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../auth/decorators';
import { InsightsService } from './insights.service';

/** KI-Einschätzung des Verbrauchs über alle Zähler des Nutzers. */
@Controller('insights')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @Get()
  get(@CurrentUser() u: AuthUser) {
    return this.insights.get(u.id);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@CurrentUser() u: AuthUser) {
    return this.insights.refresh(u.id);
  }
}
