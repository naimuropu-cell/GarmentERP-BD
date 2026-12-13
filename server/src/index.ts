import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import apiRouter from './routes/api.routes';

import { PostgresStore } from './services/postgresStore';

const app = express();
const PORT = process.env.PORT || 5000;
const production = process.env.NODE_ENV === 'production';
const database = process.env.DATABASE_URL ? new PostgresStore(process.env.DATABASE_URL) : undefined;

// Core Middlewares
app.use(cors({
  origin: production ? process.env.ERP_WEB_ORIGIN ?? false : '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use('/api/v1/orders/po/import', express.json({ limit: '512kb' }));
app.use(express.json());

// Request logging middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} - ${res.statusCode} (${duration}ms)`);
  });
  next();
});

// Health check & root status
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'HEALTHY',
    service: 'GarmentERP BD Backend API',
    timezone: 'Asia/Dhaka',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Mount Central API Router
if (database) app.use('/api/v1', database.middleware);
app.use('/api/v1', apiRouter);

// 404 Handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `The requested endpoint [${req.method} ${req.originalUrl}] does not exist.`
    }
  });
});

// Global Error Handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('Unhandled Server Exception:', err);
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred processing your request.'
    }
  });
});

async function start() {
  if (production) {
    const accessSecret = process.env.JWT_SECRET;
    const refreshSecret = process.env.JWT_REFRESH_SECRET;
    if (!database || !accessSecret || !refreshSecret || accessSecret.length < 32 ||
        refreshSecret.length < 32 || accessSecret === refreshSecret) {
      throw new Error('Production requires DATABASE_URL and distinct JWT_SECRET and JWT_REFRESH_SECRET values of at least 32 characters.');
    }
  }
  await database?.initialize();
  const server = app.listen(PORT, () => console.log(`GarmentERP BD listening on port ${PORT}`));
  const close = () => server.close(() => void database?.close());
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}

if (process.env.NODE_ENV !== 'test') {
  void start().catch(async error => {
    console.error('GarmentERP BD startup failed:', error instanceof Error ? error.message : error);
    await database?.close();
    process.exitCode = 1;
  });
}

export default app;
