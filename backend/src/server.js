import { createApp } from './app.js';

import { env } from './config/env.js';
import { closePool } from './config/db.js';

const app = createApp();

// Start listening for HTTP requests.
const server = app.listen(env.port, env.host, () => {
  console.log(
    `SentinelPay API running at http://${env.host}:${env.port}`
  );
});

let shuttingDown = false;

// Gracefully shut down the server.
function shutdown(signal) {
  if (shuttingDown) return;

  shuttingDown = true;

  console.log(`\n${signal} received. Shutting down...`);

  // Stop accepting new requests.
  server.close(async () => {
    try {
      // Close MySQL connections.
      await closePool();

      console.log('SentinelPay server stopped.');

    } catch (error) {
      console.error('Error during shutdown:', error);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));