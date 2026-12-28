import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';

import { scanDirectory } from '../aegis-scanner/src/index.js';
import { generateMarkdownReport, generateHTMLReport, ISO27001_CONTROLS } from '../aegis-compliance/src/index.js';

describe('AEGIS Core Smoke & Compliance Tests', () => {
  const mockDir = path.resolve('./mock-project');

  test('scanDirectory detects expected fixture findings in mock-project', async () => {
    const results = await scanDirectory(mockDir);
    assert.equal(results.meta.filesScanned, 2);
    assert.ok(results.meta.totalIssues >= 6);

    const ruleIds = results.issues.map((issue) => issue.ruleId);
    for (const ruleId of ['SEC-001', 'SEC-002', 'SEC-004', 'VULN-001', 'VULN-002', 'VULN-003']) {
      assert.ok(ruleIds.includes(ruleId), `${ruleId} was not reported`);
    }
  });

  test('generateMarkdownReport and generateHTMLReport include ISO 27001 controls', async () => {
    const results = await scanDirectory(mockDir);
    const gitInfo = {
      latestCommit: 'abc1234567890',
      author: 'CI Test Runner',
      signedCommitsCount: 1
    };

    const md = generateMarkdownReport(results, gitInfo);
    const html = generateHTMLReport(results, gitInfo);

    for (const controlId of Object.keys(ISO27001_CONTROLS)) {
      assert.ok(md.includes(controlId));
      assert.ok(html.includes(controlId));
    }
    assert.ok(!html.includes('<div>" + content + "</div>'));
  });
});
