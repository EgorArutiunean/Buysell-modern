import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ErrorResponseDto } from '../openapi/error-response.dto';
import { RegisterRequestDto, RegistrationResponseDto, VerifyEmailRequestDto, VerifyEmailResponseDto } from './auth.dto';
import { AuthService } from './auth.service';

/**
 * HTTP entry point for authentication actions. Business rules live in AuthService.
 */
@ApiTags('Auth')
@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // Registration intentionally leaves the caller signed out until email confirmation.
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'registerWithEmail',
    summary:     'Register a user account with email and password',
    description:
      'Creates an unverified active account and emails a single-use verification link. ' +
      'Normalizes email to lowercase and accepts only one bare mailbox (no display names, angle brackets, or lists). ' +
      'Requires a password between 8 and 128 characters and preserves leading/trailing whitespace verbatim. ' +
      'Rejects unexpected JSON properties. Intentionally sets no `Set-Cookie` header; the caller remains signed out until email confirmation and explicit sign-in.',
  })
  @ZodResponse({
    status:      HttpStatus.CREATED,
    description: 'Unverified account created and confirmation email sent.',
    type:        RegistrationResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid request body, malformed email, password out of range, or unexpected fields.',
    type:        ErrorResponseDto,
  })
  @ApiConflictResponse({
    description: 'An account with this email already exists.',
    type:        ErrorResponseDto,
    example:     {
      statusCode: 409,
      message:    'An account with this email already exists.',
      error:      'Conflict',
    },
  })
  register(@Body() body: RegisterRequestDto): Promise<RegistrationResponseDto> {
    return this.auth.register(body);
  }

  // Email confirmation consumes the emailed link; the caller stays signed out.
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'verifyEmail',
    summary:     'Confirm an email address with the emailed verification link token',
    description: 'Consumes the single-use verify_email token and sets users.email, users.emailVerifiedAt, and users.updatedAt in the same transaction. Unknown, already used, expired, or wrong-purpose tokens return 400 and change nothing. Intentionally sets no `Set-Cookie` header; the caller remains signed out until explicit sign-in.',
  })
  @ZodResponse({ status: HttpStatus.OK, description: 'Email confirmed; the caller is not signed in yet.', type: VerifyEmailResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid request body, or an unknown, already used, expired, or wrong-purpose verification link.', type: ErrorResponseDto, example: { statusCode: 400, message: 'Verification link is invalid or has expired.' } })
  verifyEmail(@Body() body: VerifyEmailRequestDto): Promise<VerifyEmailResponseDto> {
    return this.auth.confirmEmail(body);
  }
}
