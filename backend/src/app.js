import express from 'express';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import { env } from './config/env.js';

import apiRoutes from './routes.js';

import { notFoundHandler } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  // Hide unnecessary server-identification header.
  app.disable('x-powered-by');

  // Log HTTP requests.
  app.use(
    morgan(env.nodeEnv === 'production' ? 'combined' : 'dev')
  );

  // Parse JSON request bodies.
  app.use(express.json({ limit: '1mb' }));

  // Parse incoming cookies.
  app.use(cookieParser());

  // Mount api routes
  app.use('/api', apiRoutes);

  // Handle unmatched routes.
  app.use(notFoundHandler);

  // Centralized error handling.
  app.use(errorHandler);

  return app;
}