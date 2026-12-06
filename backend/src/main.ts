import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadEnv } from './common/env';
import { configureApp } from './setup';

try {
  process.loadEnvFile();
} catch {
  // no .env file; rely on the process environment
}

async function bootstrap() {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  await app.listen(env.port);
  console.log(`API listening on http://localhost:${env.port}/api`);
}

bootstrap();
