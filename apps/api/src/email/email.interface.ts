export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailDeliveryResult {
  delivered: boolean;
  provider: string;
  messageId?: string;
  error?: string;
}

export interface EmailAdapter {
  send(message: EmailMessage): Promise<EmailDeliveryResult>;
}
