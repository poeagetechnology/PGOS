import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { loadEnv } from './common/env';

export function configureApp(app: INestApplication) {
  const env = loadEnv();
  (app as any).set('trust proxy', 1);
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.use(cookieParser());
  (app as any).useBodyParser('json', { limit: '6mb' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  // The public enquiry endpoints are embedded on company websites, so they accept any origin (no credentials).
  app.enableCors((req: any, cb: (err: Error | null, opts: any) => void) => {
    const isPublic = typeof req.url === 'string' && req.url.startsWith('/api/public/');
    const origin = req.headers.origin as string | undefined;
    if (isPublic) return cb(null, { origin: true, methods: ['GET', 'POST'], credentials: false });
    cb(null, {
      origin: !origin || env.corsOrigins.includes(origin),
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Company-Id', 'X-Requested-With'],
      exposedHeaders: ['Content-Disposition'],
    });
  });

  if (!env.isProd || process.env.ENABLE_API_DOCS === 'true') {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Poeage Groups API').setVersion('0.1').addBearerAuth().addApiKey({ type: 'apiKey', name: 'X-Company-Id', in: 'header' }, 'company').build(),
    );
    SwaggerModule.setup('api/docs', app, doc);
  }
}
