import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { requestId } from './middleware/requestId.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import healthRoutes from './routes/healthRoutes.js';
import testRoutes from './routes/testRoutes.js';
import mediaRoutes from './routes/mediaRoutes.js';
import albumRoutes from './routes/albumRoutes.js';
import peopleRoutes from './routes/peopleRoutes.js';

const app = express();

app.use(requestId);
app.use((req, _res, next) => {
  logger.info('Incoming request', {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
  });
  next();
});

app.use(
  cors({
    origin: env.frontendUrl,
    credentials: true,
  })
);

app.use(express.json());

app.use('/api', healthRoutes);
app.use('/api/test', testRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/albums', albumRoutes);
app.use('/api/people', peopleRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
