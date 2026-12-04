import { Router } from 'express';

import healthRoutes from './modules/health/health.routes.js';

const router = Router();

// Mount feature routers here as the project grows.
router.use(healthRoutes);

export default router;