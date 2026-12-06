import { Module } from '@nestjs/common';
import { TargetsModule } from '../targets/targets.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({ imports: [TargetsModule], controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
