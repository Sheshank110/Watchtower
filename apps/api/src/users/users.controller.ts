import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ErrorCodes } from '@watchtower/shared';
import {
  ChangePasswordDto,
  UpdateProfileDto,
  changePasswordSchema,
  updateProfileSchema,
} from '@watchtower/validators';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth('JWT-auth')
@Controller('users')
@UseGuards(AuthGuard, RateLimitGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  private assertJwtUserSession(user: AuthenticatedPrincipal): void {
    if (user.authType !== 'jwt') {
      throw new ForbiddenException({
        code: ErrorCodes.FORBIDDEN,
        message: 'User profile endpoints require a user JWT session, not an organization API key.',
      });
    }
  }

  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user profile and organizations' })
  async getMe(@CurrentUser() user: AuthenticatedPrincipal) {
    this.assertJwtUserSession(user);
    return this.usersService.getMe(user.id);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update authenticated user profile' })
  async updateMe(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateProfileSchema)) dto: UpdateProfileDto,
    @Req() req: Request,
  ) {
    this.assertJwtUserSession(user);
    return this.usersService.updateMe(user.id, dto, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post('me/change-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change password and revoke other sessions' })
  async changePassword(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(changePasswordSchema)) dto: ChangePasswordDto,
    @Req() req: Request,
  ) {
    this.assertJwtUserSession(user);
    return this.usersService.changePassword(user.id, user.sessionId, dto, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }
}
