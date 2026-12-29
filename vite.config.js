import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

// Workers Builds provides the commit in the environment; elsewhere ask git.
function commit() {
  if (process.env.WORKERS_CI_COMMIT_SHA) return process.env.WORKERS_CI_COMMIT_SHA;
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown'; // e.g. built from a zip download
  }
}

export default defineConfig({
  plugins: [{
    name: 'commit-sha',
    transformIndexHtml: (html) => {
      const sha = commit();
      return html.replaceAll('%COMMIT_FULL%', sha).replaceAll('%COMMIT%', sha.slice(0, 8));
    },
  }],
});
