import { Router } from 'express';

import healthRoutes from './modules/health/health.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import referenceRoutes from './modules/reference/reference.routes.js';
import walletsRoutes from './modules/wallets/wallets.routes.js';
import transactionsRoutes from './modules/transactions/transactions.routes.js';

const router = Router();

router.use(healthRoutes);
router.use('/auth', authRoutes);
router.use('/reference', referenceRoutes);
router.use('/wallets', walletsRoutes);
router.use('/transactions', transactionsRoutes);

export default router;