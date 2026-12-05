import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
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
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth('JWT-auth')
@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user profile and organizations' })
  async getMe(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.usersService.getMe(user.id);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update authenticated user profile' })
  async updateMe(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateProfileSchema)) dto: UpdateProfileDto,
    @Req() req: Request,
  ) {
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
    return this.usersService.changePassword(user.id, user.sessionId, dto, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }
}
