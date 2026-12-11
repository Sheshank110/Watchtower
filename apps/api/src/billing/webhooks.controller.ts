import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  RAZORPAY_SIGNATURE_HEADER_NAME,
  STRIPE_SIGNATURE_HEADER_NAME,
} from '@watchtower/shared';
import { Request } from 'express';
import { SkipCsrf } from '../common/decorators/security.decorator';
import { BillingService } from './billing.service';

@ApiTags('Payment Webhooks')
@SkipCsrf()
@Controller('webhooks/payments')
export class PaymentWebhooksController {
  constructor(private readonly billingService: BillingService) {}

  @Post(':provider')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify signed payment gateway webhook and process idempotently' })
  async handleWebhook(
    @Param('provider') provider: string,
    @Headers(STRIPE_SIGNATURE_HEADER_NAME) stripeSig: string | undefined,
    @Headers(RAZORPAY_SIGNATURE_HEADER_NAME) razorpaySig: string | undefined,
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: Record<string, unknown>,
  ) {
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
