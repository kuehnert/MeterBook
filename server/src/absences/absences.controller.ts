import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { IsDateString, IsInt, IsOptional, Max, Min } from 'class-validator';
import { AuthUser, CurrentUser } from '../auth/decorators';
import { InsightsService } from '../insights/insights.service';
import { PrismaService } from '../prisma.service';

class AbsenceDto {
  @IsDateString({}, { message: 'Ungültiges Datum' })
  startAt: string;
  /** Exklusives Ende (0 Uhr am Tag nach dem letzten Abwesenheitstag); null = Rückkehr offen */
  @IsOptional()
  @IsDateString({}, { message: 'Ungültiges Datum' })
  endAt?: string | null;
  @IsInt()
  @Min(0)
  @Max(100)
  expectedPercent: number;
}

/** Abwesenheiten gelten für alle Zähler des Nutzers. */
@Controller('me/absences')
export class AbsencesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly insights: InsightsService,
  ) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.prisma.absence.findMany({
      where: { userId: u.id },
      orderBy: { startAt: 'desc' },
      select: { id: true, startAt: true, endAt: true, expectedPercent: true },
    });
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() dto: AbsenceDto) {
    await this.prisma.absence.create({ data: { ...(await this.check(u.id, dto)), userId: u.id } });
    await this.insights.schedule(u.id);
    return this.list(u);
  }

  @Put(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: AbsenceDto) {
    await this.find(u.id, id);
    await this.prisma.absence.update({ where: { id }, data: await this.check(u.id, dto, id) });
    await this.insights.schedule(u.id);
    return this.list(u);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.find(u.id, id);
    await this.prisma.absence.delete({ where: { id } });
    await this.insights.schedule(u.id);
  }

  private async find(userId: string, id: string) {
    if (!(await this.prisma.absence.findFirst({ where: { id, userId } }))) throw new NotFoundException('Abwesenheit nicht gefunden');
  }

  private async check(userId: string, dto: AbsenceDto, ignoreId?: string) {
    const startAt = new Date(dto.startAt);
    const endAt = dto.endAt ? new Date(dto.endAt) : null;
    if (endAt && endAt <= startAt) throw new BadRequestException('Die Rückkehr liegt vor der Abreise');
    const others = await this.prisma.absence.findMany({ where: { userId, id: { not: ignoreId } } });
    if (others.some((o) => (!endAt || o.startAt < endAt) && (!o.endAt || o.endAt > startAt))) {
      throw new BadRequestException('Der Zeitraum überschneidet sich mit einer anderen Abwesenheit');
    }
    return { startAt, endAt, expectedPercent: dto.expectedPercent };
  }
}
