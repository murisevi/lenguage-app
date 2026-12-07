import { spawn } from 'bun';

const api = spawn(['bun', 'run', '--cwd', 'apps/api', 'dev'], {
  stdout: 'inherit',
  stderr: 'inherit',
});

const web = spawn(['bun', 'run', '--cwd', 'apps/web', 'dev'], {
  stdout: 'inherit',
  stderr: 'inherit',
});

process.on('SIGINT', () => {
  api.kill();
  web.kill();
  process.exit(0);
});

await Promise.all([api.exited, web.exited]);
