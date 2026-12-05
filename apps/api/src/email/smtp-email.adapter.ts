import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { AppConfigService } from '../config/app-config.service';
import {
  EmailAdapter,
  EmailDeliveryResult,
  EmailMessage,
} from './email.interface';

@Injectable()
export class SmtpEmailAdapter implements EmailAdapter {
  private readonly logger = new Logger(SmtpEmailAdapter.name);
  private readonly transporter: nodemailer.Transporter;

  constructor(private readonly config: AppConfigService) {
    this.transporter = nodemailer.createTransport({
      host: this.config.smtpHost,
      port: this.config.smtpPort,
      secure: this.config.smtpSecure,
      ...(this.config.smtpUser
        ? {
            auth: {
              user: this.config.smtpUser,
              pass: this.config.smtpPass,
            },
          }
        : {}),
      connectionTimeout: 4000,
      greetingTimeout: 4000,
      socketTimeout: 5000,
    });
  }

  async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    try {
      const info = await this.transporter.sendMail({
        from: this.config.smtpFrom,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return {
        delivered: true,
        provider: 'smtp',
        messageId: info.messageId,
      };
    } catch (error) {
      const msg = (error as Error).message;
      this.logger.warn(
        `SMTP email delivery failed for recipient (host=${this.config.smtpHost}:${this.config.smtpPort}): ${msg}`,
      );
      return {
        delivered: false,
        provider: 'smtp',
        error: msg,
      };
    }
  }
}
