export interface Env {
  databaseUrl: string;
  jwtAccessSecret: string;
  accessTtlMinutes: number;
  refreshTtlDays: number;
  port: number;
  corsOrigins: string[];
  cookieSameSite: 'lax' | 'strict' | 'none';
  cookieSecure: boolean;
  isProd: boolean;
}

export function loadEnv(): Env {
  const secret = process.env.JWT_ACCESS_SECRET ?? '';
  if (secret.length < 32) {
    throw new Error('JWT_ACCESS_SECRET must be set and at least 32 characters long');
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must be set');
  const sameSite = (process.env.COOKIE_SAMESITE ?? 'lax') as Env['cookieSameSite'];
  return {
    databaseUrl: process.env.DATABASE_URL,
    jwtAccessSecret: secret,
    accessTtlMinutes: Number(process.env.ACCESS_TOKEN_TTL_MINUTES ?? 15),
    refreshTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 7),
    port: Number(process.env.PORT ?? 4000),
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
    cookieSameSite: sameSite,
    cookieSecure: process.env.COOKIE_SECURE === 'true' || sameSite === 'none',
    isProd: process.env.NODE_ENV === 'production',
  };
}
