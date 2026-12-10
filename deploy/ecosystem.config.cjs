const path = require('path');

// 关键约束：当前房间状态与 express-session 存储在单进程内存中，
// 必须保持 instances: 1 与 exec_mode: 'fork'，严禁启用 cluster 多进程模式。
module.exports = {
  apps: [
    {
      name: 'cs2-hub',
      cwd: path.resolve(__dirname, '..'),
      script: 'server/index.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      kill_timeout: 5000,
      merge_logs: true,
      time: true
    }
  ]
};
