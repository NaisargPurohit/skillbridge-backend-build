import express from 'express';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { logger } from './utils/logger.js';
import { requestId } from './middleware/requestId.js';
import { errorHandler } from './middleware/errorHandler.js';
import { AppError } from './utils/errors.js';
import { applySecurityMiddleware } from './middleware/security.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { authenticate } from './middleware/auth.js';
import { getMe } from './controllers/authController.js';
import healthRoutes from './routes/healthRoutes.js';
import authRoutes from './routes/authRoutes.js';
import orgRoutes from './routes/orgRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import walletRoutes from './routes/walletRoutes.js';
import skillRoutes from './routes/skillRoutes.js';
import studentRoutes from './routes/studentRoutes.js';
import projectRoutes from './routes/projectRoutes.js';
import applicationRoutes from './routes/applicationRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import submissionRoutes from './routes/submissionRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import streakRoutes from './routes/streakRoutes.js';
import passportRoutes from './routes/passportRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import premiumRoutes from './routes/premiumRoutes.js';
import stakeRoutes from './routes/stakeRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import insightRoutes from './routes/insightRoutes.js';
import privacyRoutes from './routes/privacyRoutes.js';
import savedSearchRoutes from './routes/savedSearchRoutes.js';

export const createApp = () => {
  const app = express();

  // Attach unique Request ID
  app.use(requestId);

  // Cookie parser
  app.use(cookieParser());

  // JSON body parser with 100kb limit (must run before mongoSanitize)
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));

  // Apply baseline security (Helmet, CORS, Mongo sanitize, x-powered-by, trust proxy)
  applySecurityMiddleware(app);

  // Pino HTTP request logging with credential redaction
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      autoLogging: {
        ignore: (req) => Boolean(req.url?.startsWith('/api/health')),
      },
      customProps: (req) => ({
        requestId: req.id,
      }),
      serializers: {
        req(req) {
          const sanitizedHeaders = { ...req.headers };
          delete sanitizedHeaders.cookie;
          delete sanitizedHeaders.authorization;
          delete sanitizedHeaders['x-access-token'];

          return {
            id: req.id,
            method: req.method,
            url: req.url,
            query: req.query,
            headers: sanitizedHeaders,
          };
        },
      },
    })
  );

  // Apply global rate limiting to all /api routes
  app.use('/api', globalLimiter);

  // API routes
  app.use('/api', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.get('/api/me', authenticate, getMe);
  app.use('/api/orgs', orgRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/wallet', walletRoutes);
  app.use('/api/skills', skillRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/applications', applicationRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/submissions', submissionRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/streak', streakRoutes);
  app.use('/api/passport', passportRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/premium', premiumRoutes);
  app.use('/api/stakes', stakeRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/insights', insightRoutes);
  app.use('/api/privacy', privacyRoutes);
  app.use('/api/saved-searches', savedSearchRoutes);

  // Unknown route handler returning 404 in standard envelope
  app.use('*', (req, res, next) => {
    next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found`));
  });

  // Central error handler
  app.use(errorHandler);

  return app;
};

export default createApp;
