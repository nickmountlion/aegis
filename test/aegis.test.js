import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { generateHTMLReport, readGitInfo } from '../aegis-compliance/src/index.js';

const cli = fileURLToPath(new URL('../aegis-cli/bin/aegis.js', import.meta.url));
const port = 20000 + (process.pid % 20000);
let folder;
let dashboard;

function get(pathname, { address = '127.0.0.1', host = `localhost:${port}` } = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: address, port, path: pathname, headers: { host } }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

function git(...args) {
  return execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' }).trim();
}

before(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-'));
  dashboard = spawn(process.execPath, [cli, 'dashboard', '-p', String(port)]);
  await new Promise((resolve, reject) => {
    dashboard.stdout.on('data', (chunk) => { if (String(chunk).includes('running')) resolve(); });
    dashboard.on('exit', () => reject(new Error('The dashboard did not start')));
  });
});

after(() => {
  dashboard.kill();
  fs.rmSync(folder, { recursive: true, force: true });
});

test('the dashboard serves this computer', async () => {
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/app.js')).status, 200);
});

test('the dashboard is closed to the network', async () => {
  const outside = Object.values(os.networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal);
  for (const { address } of outside) {
    await assert.rejects(get('/', { address }), { code: 'ECONNREFUSED' });
  }
});

test('bad requests are refused and do not stop the dashboard', async () => {
  assert.equal((await get('/api/scan', { host: 'not a host' })).status, 403);
  assert.equal((await get('/api/scan', { host: 'example.com' })).status, 403);
  assert.equal((await get('//')).status, 400);
  assert.equal((await get('/')).status, 200);
});

test('audit evidence comes from git', async () => {
  assert.deepEqual(await readGitInfo(folder), {});

  git('init', '-q');
  assert.deepEqual(await readGitInfo(folder), {}); // no commits yet

  const identity = ['-c', 'user.name=Ada Example', '-c', 'user.email=ada@example.test'];
  const message = 'First\n\ngpgsig in a message is not a signature';
  git(...identity, '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', message);
  const latestCommit = git('rev-parse', 'HEAD');
  assert.deepEqual(await readGitInfo(folder), { latestCommit, author: 'Ada Example', signedCommitsCount: 0 });

  const { gitInfo } = JSON.parse((await get(`/api/scan?path=${encodeURIComponent(folder)}`)).body);
  assert.equal(gitInfo.latestCommit, latestCommit);

  const signed = git('cat-file', 'commit', 'HEAD').replace('\n\n', '\ngpgsig -----BEGIN SSH SIGNATURE-----\n test\n\n');
  const hash = execFileSync('git', ['-C', folder, 'hash-object', '-t', 'commit', '-w', '--stdin'], {
    encoding: 'utf8',
    input: `${signed}\n`
  }).trim();
  git('update-ref', 'HEAD', hash);
  assert.equal((await readGitInfo(folder)).signedCommitsCount, 1);
});

test('an author name cannot add HTML to the report', () => {
  const meta = { filesScanned: 1, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, totalIssues: 0 };
  const html = generateHTMLReport({ meta, issues: [] }, { latestCommit: 'abc1234', author: '<img src=x>' });
  assert.ok(!html.includes('<img src=x>'));
});
