import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma.service';
import { seedBase } from '../src/seed';
import { configureApp } from '../src/setup';

export const ADMIN = { email: 'root@test.example', password: 'RootPass#12345' };
export const PASSWORD = 'TestPass#12345';

export interface Harness {
  app: INestApplication;
  prisma: PrismaService;
  http: () => ReturnType<typeof request>;
  login: (email: string, password?: string) => Promise<{ token: string; res: request.Response }>;
  /** Authenticated request builder for a company context. */
  as: (token: string, companyId?: string) => {
    get: (url: string) => request.Test;
    post: (url: string) => request.Test;
    patch: (url: string) => request.Test;
    delete: (url: string) => request.Test;
  };
  close: () => Promise<void>;
}

export async function createHarness(): Promise<Harness> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  await seedBase(prisma as unknown as PrismaClient, { adminEmail: ADMIN.email, adminPassword: ADMIN.password });

  const http = () => request(app.getHttpServer());
  const login = async (email: string, password = PASSWORD) => {
    const res = await http().post('/api/auth/login').send({ email, password });
    return { token: res.body.accessToken as string, res };
  };
  const as = (token: string, companyId?: string) => {
    const wrap = (m: 'get' | 'post' | 'patch' | 'delete') => (url: string) => {
      const r = http()[m](`/api${url}`).set('Authorization', `Bearer ${token}`);
      return companyId ? r.set('X-Company-Id', companyId) : r;
    };
    return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), delete: wrap('delete') };
  };
  return { app, prisma, http, login, as, close: () => app.close() };
}
