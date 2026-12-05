import { Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import {
  EmailAdapter,
  EmailDeliveryResult,
  EmailMessage,
} from './email.interface';
import { SmtpEmailAdapter } from './smtp-email.adapter';

export interface CapturedEmail extends EmailMessage {
  sentAt: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly capturedEmails: CapturedEmail[] = [];

  constructor(
    private readonly config: AppConfigService,
    private readonly smtpAdapter: SmtpEmailAdapter,
  ) {}

  getCapturedEmails(): readonly CapturedEmail[] {
    return this.capturedEmails;
  }

  clearCapturedEmails(): void {
    this.capturedEmails.length = 0;
  }

  async sendEmail(message: EmailMessage): Promise<EmailDeliveryResult> {
    if (this.config.nodeEnv !== 'production') {
      this.capturedEmails.push({
        ...message,
        sentAt: new Date().toISOString(),
      });
      if (this.capturedEmails.length > 100) {
        this.capturedEmails.shift();
      }
    }

    if (this.config.emailProvider === 'console' || this.config.nodeEnv === 'test') {
      this.logger.log(
        `[Email:${this.config.emailProvider}] To=${message.to} Subject="${message.subject}"`,
      );
      return {
        delivered: true,
        provider: 'console',
        messageId: `console-${Date.now()}`,
      };
    }

    const adapter: EmailAdapter = this.smtpAdapter;
    const result = await adapter.send(message);
    if (!result.delivered) {
      this.logger.log(
        `[Email:FallbackLog] To=${message.to} Subject="${message.subject}"`,
      );
    }
    return result;
  }

  async sendVerificationEmail(params: {
    to: string;
    fullName: string;
    rawToken: string;
  }): Promise<EmailDeliveryResult> {
    const verifyUrl = `${this.config.appUrl}/verify-email?token=${encodeURIComponent(params.rawToken)}`;
    return this.sendEmail({
      to: params.to,
      subject: 'Verify your Watchtower email address',
      text: `Hello ${params.fullName},\n\nVerify your Watchtower email address using this link (expires in 24 hours):\n${verifyUrl}\n\nIf you did not create this account, you can safely ignore this message.`,
      html: `
        <div style="font-family: Inter, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #0f172a;">Verify your Watchtower email</h2>
          <p>Hello ${escapeHtml(params.fullName)},</p>
          <p>Confirm your email address to complete your Watchtower account setup. This link expires in 24 hours.</p>
          <p style="margin: 24px 0;">
            <a href="${verifyUrl}" style="background-color: #2563eb; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: 600;">Verify Email Address</a>
          </p>
          <p style="font-size: 12px; color: #64748b;">Or copy and paste this URL: ${verifyUrl}</p>
        </div>
      `,
    });
  }

  async sendPasswordResetEmail(params: {
    to: string;
    fullName: string;
    rawToken: string;
  }): Promise<EmailDeliveryResult> {
    const resetUrl = `${this.config.appUrl}/reset-password?token=${encodeURIComponent(params.rawToken)}`;
    return this.sendEmail({
      to: params.to,
      subject: 'Reset your Watchtower password',
      text: `Hello ${params.fullName},\n\nReset your Watchtower password using this one-time link (expires in 60 minutes):\n${resetUrl}\n\nIf you did not request a password reset, no action is needed.`,
      html: `
        <div style="font-family: Inter, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #0f172a;">Password Reset Request</h2>
          <p>Hello ${escapeHtml(params.fullName)},</p>
          <p>We received a request to reset your Watchtower password. This link expires in 60 minutes and can only be used once.</p>
          <p style="margin: 24px 0;">
            <a href="${resetUrl}" style="background-color: #2563eb; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: 600;">Reset Password</a>
          </p>
          <p style="font-size: 12px; color: #64748b;">If you did not request this, you can safely ignore this email.</p>
        </div>
      `,
    });
  }

  async sendInvitationEmail(params: {
    to: string;
    organizationName: string;
    inviterName: string;
    role: string;
    rawToken: string;
  }): Promise<EmailDeliveryResult> {
    const acceptUrl = `${this.config.appUrl}/invitations/accept?token=${encodeURIComponent(params.rawToken)}`;
    return this.sendEmail({
      to: params.to,
      subject: `You're invited to join ${params.organizationName} on Watchtower`,
      text: `${params.inviterName} invited you to join ${params.organizationName} as ${params.role}.\n\nAccept invitation (expires in 7 days):\n${acceptUrl}`,
      html: `
        <div style="font-family: Inter, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #0f172a;">Team Invitation</h2>
          <p><strong>${escapeHtml(params.inviterName)}</strong> invited you to join <strong>${escapeHtml(params.organizationName)}</strong> as <strong>${escapeHtml(params.role)}</strong>.</p>
          <p style="margin: 24px 0;">
            <a href="${acceptUrl}" style="background-color: #2563eb; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: 600;">Review Invitation</a>
          </p>
          <p style="font-size: 12px; color: #64748b;">This invitation expires in 7 days.</p>
        </div>
      `,
    });
  }

  async sendSecurityAlertEmail(params: {
    to: string;
    fullName: string;
    eventTitle: string;
    details: string;
  }): Promise<EmailDeliveryResult> {
    return this.sendEmail({
      to: params.to,
      subject: `Watchtower Security Notice: ${params.eventTitle}`,
      text: `Hello ${params.fullName},\n\nSecurity Event: ${params.eventTitle}\n${params.details}\n\nIf this was not you, please reset your password and revoke active sessions immediately.`,
      html: `
        <div style="font-family: Inter, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #b91c1c;">Security Notice: ${escapeHtml(params.eventTitle)}</h2>
          <p>Hello ${escapeHtml(params.fullName)},</p>
          <p>${escapeHtml(params.details)}</p>
          <p style="font-size: 12px; color: #64748b;">If this was not you, reset your password and revoke all sessions immediately.</p>
        </div>
      `,
    });
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
