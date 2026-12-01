import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { RoleCode } from '../../common/enums';
import { OpsBotService } from './ops-bot.service';
import { OpsChatDto, OpsDecisionDto, OpsRejectDto } from './dto/ops-bot.dto';

@ApiTags('AI 智能运维机器人 (Ops Copilot)')
@ApiBearerAuth()
@Controller('ops-bot')
export class OpsBotController {
  constructor(private readonly opsBotService: OpsBotService) {}

  @Post('chat')
  chat(@Body() body: OpsChatDto, @CurrentUser() user: AuthUser) {
    return this.opsBotService.chat(body.prompt, user);
  }

  @Get('tickets')
  listTickets(@CurrentUser() user: AuthUser) {
    return this.opsBotService.listTickets(user);
  }

  @Post('tickets/:id/submit')
  submitTicket(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.opsBotService.submitTicket(id, user);
  }

  @Post('tickets/:id/execute')
  @Roles(RoleCode.ADMIN)
  executeTicket(
    @Param('id') id: string,
    @Body() body: OpsDecisionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.opsBotService.executeTicket(id, body?.decisionNote, user);
  }

  @Post('tickets/:id/reject')
  @Roles(RoleCode.ADMIN)
  rejectTicket(
    @Param('id') id: string,
    @Body() body: OpsRejectDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.opsBotService.rejectTicket(id, body?.reason, user);
  }

  @Post('tickets/:id/cancel')
  cancelTicket(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.opsBotService.cancelTicket(id, user);
  }
}
