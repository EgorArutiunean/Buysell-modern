import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { AuthService, RegistrationResponse } from './auth.service';

/**
 * HTTP entry point for authentication actions. Business rules live in AuthService.
 */
@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // Registration intentionally leaves the caller signed out until email confirmation.
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  register(@Body() body: unknown): Promise<RegistrationResponse> {
    return this.auth.register(body);
  }
}
