import { Router } from 'express';

import { db } from '../../config/db.js';
import { AppError } from '../../lib/errors.js';

const router = Router();

router.get('/health', async (req, res) => {
  try {
    const [rows] = await db.execute(
      'SELECT 1 AS ok'
    );

    if (Number(rows[0]?.ok) !== 1) {
      throw new Error('Unexpected database health-check result.');
    }

    return res.status(200).json({
      status: 'ok',
      database: 'connected'
    });

  } catch (error) {
    throw new AppError('DB_UNAVAILABLE', {
      cause: error
    });
  }
});

export default router;