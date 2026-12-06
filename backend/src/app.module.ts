import { Module } from '@nestjs/common';
import { ActivitiesModule } from './activities/activities.module';
import { AuditController } from './audit/audit.controller';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { CompaniesModule } from './companies/companies.module';
import { CustomersModule } from './customers/customers.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DealsModule } from './deals/deals.module';
import { BoardsModule } from './boards/boards.module';
import { CalendarModule } from './calendar/calendar.module';
import { ErpModule } from './erp/erp.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { NotesModule } from './notes/notes.module';
import { NotificationsModule } from './notifications/notifications.module';
import { RemindersModule } from './reminders/reminders.module';
import { LeadsModule } from './leads/leads.module';
import { PipelinesModule } from './pipelines/pipelines.module';
import { PublicModule } from './public/public.module';
import { TargetsModule } from './targets/targets.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    CommonModule, AuthModule, CompaniesModule, UsersModule, LeadsModule, CustomersModule,
    PipelinesModule, DealsModule, ActivitiesModule, TargetsModule, DashboardModule, PublicModule, ErpModule,
    NotificationsModule, CalendarModule, NotesModule, BoardsModule, IntegrationsModule, RemindersModule,
  ],
  controllers: [AuditController],
})
export class AppModule {}
