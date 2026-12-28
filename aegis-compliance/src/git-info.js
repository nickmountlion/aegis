import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

/**
 * Read commit facts from the git repository at the given folder.
 * Signatures are counted, not verified: verifying would run whatever gpg program
 * the scanned repository's own config names.
 * @param {string} dir - Folder that holds a .git entry
 * @returns {Promise<Object>} latestCommit, author and signedCommitsCount, or {} when git has nothing to read
 */
export async function readGitInfo(dir) {
  if (!fs.existsSync(path.join(dir, '.git'))) return {};

  const root = fs.realpathSync(dir);
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(root), GIT_NO_LAZY_FETCH: '1' };
  // Set when running from a git hook, these would point at a different repository
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY']) {
    delete env[name];
  }

  return new Promise((resolve) => {
    const git = spawn('git', ['-C', root, 'rev-list', '--header', 'HEAD'], {
      env,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const info = { signedCommitsCount: 0 };
    let pending = '';

    const readCommit = (record) => {
      const [headers] = record.split('\n\n', 1);
      if (!info.latestCommit) {
        info.latestCommit = headers.split('\n', 1)[0];
        info.author = /^author (.*) <.*> \d+ [+-]\d+$/m.exec(headers)?.[1] || 'Unknown';
      }
      if (/^gpgsig(-sha256)? /m.test(headers)) info.signedCommitsCount++;
    };

    git.stdout.setEncoding('utf8');
    git.stdout.on('data', (chunk) => {
      const records = (pending + chunk).split('\0');
      pending = records.pop();
      records.forEach(readCommit);
    });
    git.on('error', () => resolve({})); // git isn't installed
    git.on('close', (code) => resolve(code === 0 && info.latestCommit ? info : {}));
  });
}
