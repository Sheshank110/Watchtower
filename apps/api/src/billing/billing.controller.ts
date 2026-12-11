import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateCheckoutSessionDto,
  createCheckoutSessionSchema,
  UpdateBillingProfileDto,
  updateBillingProfileSchema,
} from '@watchtower/validators';
import { Request, Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimit } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { BillingService } from './billing.service';

@ApiTags('Subscriptions & Billing')
@Controller()
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('plans')
  @ApiOperation({ summary: 'List active commercial subscription plans and entitlements' })
  async listPlans() {
    return this.billingService.listPlans();
  }

  @Get('organizations/:organizationId/subscription')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
  @RequirePermissions(Permissions.ORG_READ)
  @ApiOperation({ summary: 'Get active subscription plan and resource usage quota snapshot' })
  async getSubscription(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.billingService.getSubscriptionView(organizationId);
  }

  @Post('organizations/:organizationId/subscription/checkout')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
  @RequirePermissions(Permissions.BILLING_MANAGE)
  @RateLimit(15, 60)
  @ApiOperation({ summary: 'Create a test/sandbox or provider checkout session for plan changes' })
  async createCheckout(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createCheckoutSessionSchema)) dto: CreateCheckoutSessionDto,
    @Req() req: Request,
  ) {
    return this.billingService.createCheckoutSession({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post('organizations/:organizationId/subscription/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
  @RequirePermissions(Permissions.BILLING_MANAGE)
  @ApiOperation({ summary: 'Cancel subscription at period end or immediately' })
  async cancelSubscription(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() body: { immediate?: boolean },
    @Req() req: Request,
  ) {
    return this.billingService.cancelSubscription({
      organizationId,
      userId: user.id,
      immediate: Boolean(body?.immediate),
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get('organizations/:organizationId/billing')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
  @RequirePermissions(Permissions.BILLING_READ)
  @ApiOperation({ summary: 'Get billing overview, profile, payment history, and invoices' })
  async getBillingOverview(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.billingService.getBillingOverview(organizationId);
  }

  @Patch('organizations/:organizationId/billing/profile')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
  @RequirePermissions(Permissions.BILLING_MANAGE)
  @ApiOperation({ summary: 'Update configurable tax rate, VAT/GST tax ID, and invoice billing profile' })
  async updateBillingProfile(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateBillingProfileSchema)) dto: UpdateBillingProfileDto,
    @Req() req: Request,
  ) {
    return this.billingService.updateBillingProfile({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get('organizations/:organizationId/invoices')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.BILLING_READ)
  @ApiOperation({ summary: 'List organization invoices' })
  async listInvoices(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.billingService.listInvoices(organizationId);
  }

  @Get('organizations/:organizationId/invoices/:invoiceId/download')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.BILLING_READ)
  @ApiOperation({ summary: 'Download verified invoice PDF document' })
  async downloadInvoice(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.billingService.downloadInvoicePdf(
      organizationId,
      invoiceId,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get('organizations/:organizationId/payments')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.BILLING_READ)
  @ApiOperation({ summary: 'List organization payment transactions' })
  async listPayments(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.billingService.listPayments(organizationId);
  }
}
