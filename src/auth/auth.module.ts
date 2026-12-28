import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { ActionTokenService } from './action-token.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';

@Module({
  imports:     [MailModule],
  controllers: [AuthController],
  providers:   [AuthService, PasswordService, ActionTokenService],
  exports:     [AuthService, ActionTokenService],
})
export class AuthModule {}
