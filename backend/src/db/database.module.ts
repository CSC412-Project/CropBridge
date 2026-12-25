import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';

/** Makes the shared lazy DatabaseService injectable across all feature modules. */
@Global()
@Module({
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
