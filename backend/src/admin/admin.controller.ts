import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminService } from './admin.service';
import type { PublicUser } from '../auth/auth.types';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import { z } from 'zod';

const listVerificationsQuerySchema = z.object({
  status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
  type: z.enum(['farmer', 'distributor']).optional(),
});

const verifyFarmerBodySchema = z.object({
  status: z.enum(['VERIFIED', 'REJECTED']),
  notes: z.string().optional(),
});

const verifyDistributorBodySchema = z.object({
  status: z.enum(['VERIFIED', 'REJECTED']),
  notes: z.string().optional(),
});

const suspendUserBodySchema = z.object({
  suspended: z.boolean(),
  reason: z.string().optional(),
});

const flagBatchBodySchema = z.object({
  flagged: z.boolean(),
  reason: z.string().optional(),
});

const auditLogsQuerySchema = z.object({
  action: z.string().optional(),
  actorId: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().default(1),
  limit: z.coerce.number().default(50),
});

type ListVerificationsQuery = z.infer<typeof listVerificationsQuerySchema>;
type VerifyFarmerBody = z.infer<typeof verifyFarmerBodySchema>;
type VerifyDistributorBody = z.infer<typeof verifyDistributorBodySchema>;
type SuspendUserBody = z.infer<typeof suspendUserBodySchema>;
type FlagBatchBody = z.infer<typeof flagBatchBodySchema>;
type AuditLogsQuery = z.infer<typeof auditLogsQuerySchema>;

@ApiTags('admin')
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('verifications')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({ summary: 'List verifications by status and type' })
  @ApiQuery({
    name: 'status',
    enum: ['PENDING', 'VERIFIED', 'REJECTED'],
    required: false,
    type: 'string',
    description: 'Filter by verification status',
  })
  @ApiQuery({
    name: 'type',
    enum: ['farmer', 'distributor'],
    required: false,
    type: 'string',
    description: 'Filter by user type',
  })
  @ApiOkResponse({ description: 'Raw JSON list', schema: { type: 'array' } })
  @ApiForbiddenResponse({ description: 'Requires ADMIN role' })
  async listVerifications(
    @Query(new ZodValidationPipe(listVerificationsQuerySchema)) query: ListVerificationsQuery,
    @CurrentUser() _currentUser: PublicUser,
  ) {
    return this.adminService.getVerifications(query.status, query.type);
  }

  @Patch('farmers/:userId/verify')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({ summary: 'Verify or reject a farmer' })
  @ApiParam({ name: 'userId', type: 'string', format: 'uuid' })
  @ApiBody({
    description: 'Verification status and optional notes',
    type: 'object',
  })
  @ApiOkResponse({ description: 'Raw JSON updated user', schema: { type: 'object' } })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN role' })
  async verifyFarmer(
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(verifyFarmerBodySchema)) body: VerifyFarmerBody,
    @CurrentUser() _currentUser: PublicUser,
  ) {
    return this.adminService.verifyFarmer(userId, body.status, body.notes);
  }

  @Patch('distributors/:userId/verify')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({ summary: 'Verify or reject a distributor' })
  @ApiParam({ name: 'userId', type: 'string', format: 'uuid' })
  @ApiBody({
    description: 'Verification status and optional notes',
    type: 'object',
  })
  @ApiOkResponse({ description: 'Raw JSON updated user', schema: { type: 'object' } })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN role' })
  async verifyDistributor(
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(verifyDistributorBodySchema)) body: VerifyDistributorBody,
    @CurrentUser() _currentUser: PublicUser,
  ) {
    return this.adminService.verifyDistributor(userId, body.status, body.notes);
  }

  @Patch('users/:userId/suspend')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({ summary: 'Suspend or unsuspend a user' })
  @ApiParam({ name: 'userId', type: 'string', format: 'uuid' })
  @ApiBody({
    description: 'Suspension status and optional reason',
    type: 'object',
  })
  @ApiOkResponse({ description: 'Raw JSON updated user', schema: { type: 'object' } })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN role' })
  async suspendUser(
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(suspendUserBodySchema)) body: SuspendUserBody,
    @CurrentUser() _currentUser: PublicUser,
  ) {
    return this.adminService.suspendUser(userId, body);
  }

  @Patch('batches/:id/flag')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({ summary: 'Flag or unflag a batch' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiBody({
    description: 'Flag status and optional reason',
    type: 'object',
  })
  @ApiOkResponse({ description: 'Raw JSON updated batch', schema: { type: 'object' } })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN role' })
  async flagBatch(
    @Param('id') batchId: string,
    @Body(new ZodValidationPipe(flagBatchBodySchema)) body: FlagBatchBody,
    @CurrentUser() _currentUser: PublicUser,
  ) {
    return this.adminService.flagBatch(batchId, body);
  }

  @Get('audit-logs')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({ summary: 'Query audit logs' })
  @ApiQuery({
    name: 'action',
    required: false,
    type: 'string',
    description: 'Filter by action type',
  })
  @ApiQuery({
    name: 'actorId',
    required: false,
    type: 'string',
    description: 'Filter by actor user ID',
  })
  @ApiQuery({
    name: 'entityType',
    required: false,
    type: 'string',
    description: 'Filter by entity type',
  })
  @ApiQuery({
    name: 'entityId',
    required: false,
    type: 'string',
    description: 'Filter by entity ID',
  })
  @ApiQuery({
    name: 'from',
    required: false,
    type: 'string',
    format: 'date-time',
    description: 'Filter from date-time',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    type: 'string',
    format: 'date-time',
    description: 'Filter to date-time',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: 'integer',
    default: 1,
    description: 'Page number',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: 'integer',
    default: 50,
    description: 'Items per page',
  })
  @ApiOkResponse({ description: 'Raw JSON paginated audit logs', schema: { type: 'array' } })
  @ApiForbiddenResponse({ description: 'Requires ADMIN role' })
  async getAuditLogs(
    @CurrentUser() _currentUser: PublicUser,
    @Query('action') action?: string,
    @Query('actorId') actorId?: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page = 1,
    @Query('limit') limit = 50,
  ) {
    const query: AuditLogsQuery = {
      action,
      actorId,
      entityType,
      entityId,
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      page,
      limit,
    };
    return this.adminService.getAuditLogs(query);
  }
}
