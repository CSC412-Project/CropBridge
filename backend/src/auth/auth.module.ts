import { Global, Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';

@Global()
@Module({
  controllers: [UsersController],
  providers: [AuthService, UsersService, AuthGuard, RolesGuard],
  exports: [AuthService, AuthGuard, RolesGuard],
})
export class AuthModule {}
