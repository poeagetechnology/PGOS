import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { SalesDocsController } from './sales-docs.controller';
import { SalesDocsService } from './sales-docs.service';

@Module({
  controllers: [CatalogController, InventoryController, SalesDocsController, FinanceController],
  providers: [CatalogService, InventoryService, SalesDocsService, FinanceService],
})
export class ErpModule {}
