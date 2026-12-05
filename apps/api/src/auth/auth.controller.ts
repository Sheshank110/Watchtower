import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_NAME,
} from '@watchtower/shared';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  ResendVerificationDto,
  VerifyEmailDto,
  forgotPasswordSchema,
  loginSchema,
  refreshTokenSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@watchtower/validators';
import { Request, Response } from 'express';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimit, SkipCsrf } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { generateSecureToken } from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: AppConfigService,
  ) {}

  @Post('register')
  @SkipCsrf()
  @UseGuards(RateLimitGuard)
  @RateLimit(10, 60)
  @ApiOperation({ summary: 'Register a new user account and optional initial organization' })
  async register(
    @Body(new ZodValidationPipe(registerSchema)) dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(dto, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    this.setAuthCookies(res, result.accessToken, result.rawRefreshToken);
    return result.response;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @UseGuards(RateLimitGuard)
  @RateLimit(15, 60)
  @ApiOperation({ summary: 'Authenticate with email and password' })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    this.setAuthCookies(res, result.accessToken, result.rawRefreshToken);
    return result.response;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @UseGuards(RateLimitGuard)
  @RateLimit(30, 60)
  @ApiOperation({ summary: 'Rotate refresh token and issue new access credentials' })
  async refresh(
    @Body(new ZodValidationPipe(refreshTokenSchema)) body: { refreshToken?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = (req.cookies as Record<string, string> | undefined) ?? {};
    const rawRefreshToken = cookies[REFRESH_TOKEN_COOKIE_NAME] || body?.refreshToken;

    const result = await this.authService.refresh(rawRefreshToken, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    this.setAuthCookies(res, result.accessToken, result.rawRefreshToken);
    return result.response;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Log out from current session and clear cookies' })
  async logout(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.logout(user.sessionId, user.id, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    this.clearAuthCookies(res);
    return result;
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Revoke all active sessions for the current user' })
  async logoutAll(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.logoutAll(user.id, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    this.clearAuthCookies(res);
    return result;
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @ApiOperation({ summary: 'Consume one-time email verification token' })
  async verifyEmail(
    @Body(new ZodValidationPipe(verifyEmailSchema)) dto: VerifyEmailDto,
    @Req() req: Request,
  ) {
    return this.authService.verifyEmail(dto.token, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @UseGuards(RateLimitGuard)
  @RateLimit(5, 60)
  @ApiOperation({ summary: 'Resend email verification link' })
  async resendVerification(
    @Body(new ZodValidationPipe(resendVerificationSchema)) dto: ResendVerificationDto,
    @Req() req: Request,
  ) {
    return this.authService.resendVerification(dto.email, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @UseGuards(RateLimitGuard)
  @RateLimit(5, 60)
  @ApiOperation({ summary: 'Request password recovery email' })
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema)) dto: ForgotPasswordDto,
    @Req() req: Request,
  ) {
    return this.authService.forgotPassword(dto, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @UseGuards(RateLimitGuard)
  @RateLimit(10, 60)
  @ApiOperation({ summary: 'Reset password using one-time recovery token' })
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema)) dto: ResetPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.resetPassword(dto, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    this.clearAuthCookies(res);
    return result;
  }

  private setAuthCookies(
    res: Response,
    accessToken: string,
    refreshToken: string,
  ): void {
    const isSecure = this.config.cookieSecure;
    const accessMaxAgeMs = this.config.accessTokenTtlSeconds * 1000;
    const refreshMaxAgeMs = this.config.refreshTokenTtlDays * 24 * 60 * 60 * 1000;

    res.cookie(ACCESS_TOKEN_COOKIE_NAME, accessToken, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: accessMaxAgeMs,
    });

    res.cookie(REFRESH_TOKEN_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: refreshMaxAgeMs,
    });

    // Double-submit CSRF cookie readable by frontend JS
    res.cookie(CSRF_TOKEN_COOKIE_NAME, generateSecureToken(24), {
      httpOnly: false,
      secure: isSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: refreshMaxAgeMs,
    });
  }

  private clearAuthCookies(res: Response): void {
    res.clearCookie(ACCESS_TOKEN_COOKIE_NAME, { path: '/' });
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, { path: '/api/v1/auth' });
    res.clearCookie(CSRF_TOKEN_COOKIE_NAME, { path: '/' });
  }
}
