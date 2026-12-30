const path = require('node:path')

module.exports = {
  apps: [{
    name: 'madar-v3',
    cwd: path.join(__dirname, 'system'),
    script: 'apps/api/server.mjs',
    args: '--start-local --with-local-db',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    watch: false,
    max_memory_restart: '512M',
    kill_timeout: 10000,
    env: {
      NODE_ENV: 'production',
      MADAR_V3_MODE: 'local-test',
      MADAR_V3_WEB_PORT: '4173',
      MADAR_V3_API_PORT: '4174',
      MADAR_V3_DATA_ROOT: './.local-data',
    },
  }],
}
