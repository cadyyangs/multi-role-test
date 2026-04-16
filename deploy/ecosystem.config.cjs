module.exports = {
  apps: [
    {
      name: 'quality-hub-web',
      cwd: '/srv/quality-hub',
      script: 'npm',
      args: 'run start',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        QUALITY_HUB_URL: 'http://127.0.0.1:3000',
      },
      instances: 1,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
    },
    {
      name: 'quality-hub-dingtalk-stream',
      cwd: '/srv/quality-hub',
      script: 'npm',
      args: 'run dingtalk:stream',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        QUALITY_HUB_URL: 'http://127.0.0.1:3000',
        DINGTALK_STREAM_USE_PROXY: '0',
      },
      instances: 1,
      autorestart: true,
      max_restarts: 20,
      restart_delay: 5000,
    },
  ],
};
