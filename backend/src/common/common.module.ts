import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccessGuard } from './access.guard';
import { AuditService } from './audit.service';
import { loadEnv } from './env';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  imports: [
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: process.env.NODE_ENV === 'test' ? 10_000 : 300 }]),
    JwtModule.registerAsync({
      useFactory: () => {
        const env = loadEnv();
        return { secret: env.jwtAccessSecret, signOptions: { expiresIn: `${env.accessTtlMinutes}m` } };
      },
    }),
  ],
  providers: [
    PrismaService,
    AuditService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
  exports: [PrismaService, AuditService, JwtModule],
})
export class CommonModule {}
