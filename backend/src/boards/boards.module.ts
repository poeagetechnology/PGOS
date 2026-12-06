import { Module } from '@nestjs/common';
import { BoardsController, BoardsService } from './boards.controller';

@Module({ controllers: [BoardsController], providers: [BoardsService] })
export class BoardsModule {}
