import { Module } from '@nestjs/common';
import { LeadsModule } from '../leads/leads.module';
import { HooksController, IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';

@Module({ imports: [LeadsModule], controllers: [IntegrationsController, HooksController], providers: [IntegrationsService] })
export class IntegrationsModule {}
