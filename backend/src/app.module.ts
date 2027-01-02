import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AlertsModule } from './alerts/alerts.module';
import { AuditModule } from './audit/audit.module';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { BatchesModule } from './batches/batches.module';
import { CartModule } from './cart/cart.module';
import { RawJsonExceptionFilter } from './common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from './common/validation/zod-validation.pipe';
import { DatabaseModule } from './db/database.module';
import { HealthController } from './health/health.controller';
import { FarmersModule } from './farmers/farmers.module';
import { DistributorsModule } from './distributors/distributors.module';
import { MetaController } from './meta/meta.controller';
import { MediaModule } from './media/media.module';
import { OrdersModule } from './orders/orders.module';
import { ProcurementModule } from './procurement/procurement.module';
import { ProductsModule } from './products/products.module';
import { SearchModule } from './search/search.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolve(import.meta.dir, '..', '.env'),
    }),
    DatabaseModule,
    AuditModule,
    AdminModule,
    AuthModule,
    UsersModule,
    AlertsModule,
    BatchesModule,
    CartModule,
    OrdersModule,
    ProcurementModule,
    ProductsModule,
    SearchModule,
    FarmersModule,
    DistributorsModule,
    MediaModule,
  ],
  controllers: [HealthController, MetaController],
  providers: [
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
export class AppModule {}
