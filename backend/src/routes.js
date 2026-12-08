import { Router } from 'express';

import healthRoutes from './modules/health/health.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import referenceRoutes from './modules/reference/reference.routes.js';
import walletsRoutes from './modules/wallets/wallets.routes.js';
import transactionsRoutes from './modules/transactions/transactions.routes.js';
import agentRoutes from './modules/agent/agent.routes.js';
import adminRoutes from './modules/admin/admin.routes.js';
import beneficiariesRoutes from './modules/beneficiaries/beneficiaries.routes.js';
import usersRoutes from './modules/users/users.routes.js';
import auditRoutes from './modules/audit/audit.routes.js';
import ledgerRoutes from './modules/ledger/ledger.routes.js';
import reportsRoutes from './modules/reports/reports.routes.js';
import feeRuleRoutes from './modules/fees/fees.routes.js';
import riskRuleRoutes from './modules/risk-rules/risk-rules.routes.js';
import fraudRoutes from './modules/fraud/fraud.routes.js';
import supportRoutes from './modules/support/support.routes.js';

const router = Router();

router.use(healthRoutes);
router.use('/auth', authRoutes);
router.use('/me', usersRoutes);
router.use('/reference', referenceRoutes);
router.use('/wallets', walletsRoutes);
router.use('/transactions', transactionsRoutes);
router.use('/agent', agentRoutes);
router.use('/admin/fee-rules', feeRuleRoutes);
router.use('/admin', adminRoutes);
router.use('/beneficiaries', beneficiariesRoutes);
router.use('/audit-logs', auditRoutes);
router.use('/ledger', ledgerRoutes);
router.use('/reports', reportsRoutes);
router.use('/risk-rules', riskRuleRoutes);
router.use('/fraud', fraudRoutes);
router.use('/support-requests', supportRoutes);

export default router;