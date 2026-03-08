import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Allow requests from the React frontend running on localhost:3001
  app.enableCors({
    origin: 'http://localhost:3005',
  });

  await app.listen(3000);
  console.log('NestJS SSE server running on http://localhost:3000');
}
bootstrap();
