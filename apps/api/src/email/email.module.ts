import { Global, Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { SmtpEmailAdapter } from './smtp-email.adapter';

@Global()
@Module({
  providers: [SmtpEmailAdapter, EmailService],
  exports: [EmailService],
})
export class EmailModule {}
