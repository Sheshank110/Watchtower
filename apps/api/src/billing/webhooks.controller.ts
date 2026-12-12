import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCodes,
  RAZORPAY_SIGNATURE_HEADER_NAME,
  STRIPE_SIGNATURE_HEADER_NAME,
} from '@watchtower/shared';
import { Request } from 'express';
import { RateLimit, SkipCsrf } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { AppConfigService } from '../config/app-config.service';
import { BillingService } from './billing.service';

@ApiTags('Payment Webhooks')
@SkipCsrf()
@UseGuards(RateLimitGuard)
@Controller('webhooks/payments')
export class PaymentWebhooksController {
  constructor(
    private readonly billingService: BillingService,
    private readonly config: AppConfigService,
  ) {}

  @Post(':provider')
  @RateLimit(120, 60)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify signed payment gateway webhook and process idempotently' })
  async handleWebhook(
    @Param('provider') provider: string,
    @Headers(STRIPE_SIGNATURE_HEADER_NAME) stripeSig: string | undefined,
    @Headers(RAZORPAY_SIGNATURE_HEADER_NAME) razorpaySig: string | undefined,
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: Record<string, unknown>,
  ) {
    if (!req.rawBody && this.config.isProduction) {
      throw new BadRequestException({
        code: ErrorCodes.BAD_REQUEST,
        message: 'Raw request body is required for payment webhook verification.',
      });
    }
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body ?? {});
    const sig = provider.toLowerCase() === 'razorpay' ? razorpaySig : stripeSig;

    return this.billingService.handlePaymentWebhook({
      provider,
      rawBody,
      signatureHeader: sig,
      parsedBody: body ?? {},
    });
  }
}
