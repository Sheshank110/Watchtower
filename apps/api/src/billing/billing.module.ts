import { Global, Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { EntitlementsService } from './entitlements.service';
import { PaymentWebhooksController } from './webhooks.controller';

@Global()
@Module({
  imports: [AuditModule],
  controllers: [BillingController, PaymentWebhooksController],
  providers: [EntitlementsService, BillingService],
  exports: [EntitlementsService, BillingService],
})
export class BillingModule {}
