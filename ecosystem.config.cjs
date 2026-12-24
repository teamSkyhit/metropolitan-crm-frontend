'use strict';

/**
 * PM2 process file for the Metropolitan CRM frontend on the shared droplet.
 *
 * The compiled Next.js standalone server lives at `$DEPLOY_PATH/current/server.js`.
 * Keep a single fork instance and a 300M memory cap so this app cannot starve
 * the other live PM2 processes (including metropolitan-backend on port 8401).
 *
 * Use the system Node 20 binary. Do not load nvm Node 22 here: that runtime is
 * reserved for metropolitan-backend.
 */

const path = require('node:path');

const deployRoot = process.env.DEPLOY_PATH || __dirname;

module.exports = {
  apps: [
    {
      name: 'metropolitan-crm',
      cwd: path.join(deployRoot, 'current'),
      script: 'server.js',
      interpreter: process.env.NODE_BIN || '/usr/bin/node',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      kill_timeout: 8000,
      listen_timeout: 10000,
      max_memory_restart: '300M',
      merge_logs: true,
      time: true,
      env: {
        NODE_ENV: 'production',
        HOSTNAME: '127.0.0.1',
        PORT: '8402',
      },
    },
  ],
};
