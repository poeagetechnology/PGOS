import { Module } from '@nestjs/common';
import { NotesController, NotesService } from './notes.controller';

@Module({ controllers: [NotesController], providers: [NotesService] })
export class NotesModule {}
