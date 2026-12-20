/**
 * Afzal Healthcare (MediRoute India) — PM2 Process Configuration for CloudPanel VPS
 *
 * Runs as a single fork instance intentionally because auth rate limiters,
 * the 5s system settings cache, and the audit-chain write queue are in-process.
 * Move those to Redis before scaling to cluster mode / multiple instances.
 */

const appDir = process.env.APP_CURRENT_DIR || '/home/neutara/current';
const logDir = process.env.APP_LOG_DIR || '/home/neutara/logs';
const port = String(process.env.APP_PORT || process.env.PORT || '3000');
const host = process.env.APP_HOST || '127.0.0.1';

module.exports = {
  apps: [
    {
      name: process.env.PM2_APP_NAME || 'medroute',
      cwd: appDir,
      script: 'node_modules/next/dist/bin/next',
      args: `start -H ${host} -p ${port}`,
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '900M',
      min_uptime: '15s',
      max_restarts: 10,
      restart_delay: 3000,
      kill_timeout: 10000,
      merge_logs: true,
      out_file: `${logDir}/medroute-out.log`,
      error_file: `${logDir}/medroute-err.log`,
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: port,
        HOSTNAME: host,
      },
    },
  ],
};
