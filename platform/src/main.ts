import 'reflect-metadata';
import { Logger, ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { AppModule } from './app.module';
import {
  bootstrapAdmin,
  corsOrigins,
  databasePath,
  serverHost,
  serverPort,
} from './config/environment';
import { UsersService } from './users/users.service';

export function configureApplication(app: INestApplication): void {
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
}

export async function bootstrap(): Promise<void> {
  if (databasePath !== ':memory:') {
    await mkdir(dirname(databasePath), { recursive: true });
  }

  const app = await NestFactory.create(AppModule);
  configureApplication(app);
  app.enableCors({ origin: corsOrigins });
  app.enableShutdownHooks();
  await app.get(UsersService).ensureBootstrapAdmin(bootstrapAdmin);
  await app.listen(serverPort, serverHost);

  const url = `http://${serverHost}:${serverPort}/api`;
  Logger.log(`DeepTest platform started at ${url}`, 'Bootstrap');
}

if (require.main === module) {
  void bootstrap().catch((error: unknown) => {
    Logger.error(error instanceof Error ? error.stack ?? error.message : String(error), 'Bootstrap');
    process.exitCode = 1;
  });
}
