import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify from 'fastify';
import type { FastifyError } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { createGuards } from './auth/guards.js';
import type { Config } from './config.js';
import type { Db } from './db/pool.js';
import { AppError } from './lib/errors.js';
import { authRoutes } from './routes/auth.js';
import { customerRoutes } from './routes/customers.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { healthRoutes } from './routes/health.js';
import { orderRoutes } from './routes/orders.js';
import { userRoutes } from './routes/users.js';

export type AppDeps = { config: Config; db: Db };

export async function buildApp({ config, db }: AppDeps) {
  const app = Fastify({
    logger: config.env === 'test' ? false : { level: config.logLevel },
    trustProxy: true,
    // Generic request ids appear in error responses so a support report can be matched to logs.
    genReqId: () => crypto.randomUUID(),
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, {
    // The API serves JSON only; Swagger UI needs inline styles/scripts on /docs.
    contentSecurityPolicy: false,
  });
  await app.register(cors, { origin: config.corsOrigins, credentials: true });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) =>
      new AppError(429, 'RATE_LIMITED', `Too many attempts. Try again in ${context.after}.`),
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Dispatch Hub API',
        description: 'Order and delivery dispatch API. Authenticate with POST /api/auth/login.',
        version: '0.1.0',
      },
      components: {
        securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      },
      security: [{ bearerAuth: [] }],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: error.validation.map((issue) => ({
            path: `${error.validationContext ?? ''}${issue.instancePath}`,
            message: issue.message,
          })),
          requestId: request.id,
        },
      });
    }
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
          requestId: request.id,
        },
      });
    }
    if (isResponseSerializationError(error)) {
      request.log.error({ err: error }, 'response did not match its schema');
    } else if (error.statusCode && error.statusCode < 500) {
      // Fastify's own client errors (malformed JSON, payload too large, ...).
      return reply.status(error.statusCode).send({
        error: { code: 'BAD_REQUEST', message: error.message, requestId: request.id },
      });
    } else {
      request.log.error({ err: error }, 'unhandled error');
    }
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', requestId: request.id },
    });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: 'Route not found', requestId: request.id },
    }),
  );

  const guards = createGuards(config.jwtSecret);
  const deps = { config, db, guards };

  await app.register(healthRoutes, deps);
  await app.register(authRoutes, { ...deps, prefix: '/api/auth' });
  await app.register(userRoutes, { ...deps, prefix: '/api/users' });
  await app.register(customerRoutes, { ...deps, prefix: '/api/customers' });
  await app.register(orderRoutes, { ...deps, prefix: '/api/orders' });
  await app.register(dashboardRoutes, { ...deps, prefix: '/api/dashboard' });

  return app;
}

export type RouteDeps = { config: Config; db: Db; guards: ReturnType<typeof createGuards> };
