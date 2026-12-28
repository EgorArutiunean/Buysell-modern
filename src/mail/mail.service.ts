import { Injectable, OnModuleDestroy } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';

/**
 * Sends transactional emails over SMTP (caught locally by Mailpit on 127.0.0.1:54325).
 */
@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly transporter: Transporter;
  private readonly fromAddress: string;

  constructor() {
    const host       = process.env.SMTP_HOST ?? '127.0.0.1';
    const port       = Number(process.env.SMTP_PORT ?? '54325');
    this.fromAddress = process.env.MAIL_FROM ?? 'no-reply@buysell.local';
    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: false,
    });
  }

  /**
   * Sends the account confirmation email containing the single-use verification link.
   */
  async sendVerificationEmail(to: string, verificationUrl: string): Promise<void> {
    await this.transporter.sendMail({
      from:    this.fromAddress,
      to,
      subject: 'Confirm your BuySell Modern email',
      text:    [
        'Welcome to BuySell Modern.',
        '',
        'Confirm your email address by opening the link below:',
        verificationUrl,
        '',
        'This link expires in 1 hour.',
      ].join('\n'),
    });
  }

  // Close pooled SMTP sockets on shutdown so test runners exit cleanly.
  onModuleDestroy(): void {
    this.transporter.close();
  }
}
