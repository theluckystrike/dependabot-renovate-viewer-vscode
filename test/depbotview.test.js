'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  detectFormat,
  stripJson5,
  parseDepbotConfig,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildInventoryMarkdown,
} = require('../src/depbotview');
const { DepbotViewModel } = require('../src/view');
const { editorHtml, csp } = require('../src/html');

const SAMPLES = path.join(__dirname, '..', 'samples');

describe('Dependabot & Renovate config parser', () => {
  it('detects dependabot.yml, renovate.json and renovate.json5 formats accurately', () => {
    assert.equal(detectFormat('version: 2\nupdates:\n  - package-ecosystem: npm', 'dependabot.yml'), 'Dependabot Config');
    assert.equal(detectFormat('{"extends":["config:recommended"]}', 'renovate.json'), 'Renovate Config (JSON)');
    assert.equal(detectFormat('{ // comment\n extends: ["config:recommended"], }', 'renovate.json5'), 'Renovate Config (JSON5)');
  });

  it('parses JSON5 with comments, bare keys and trailing commas', () => {
    const parsed = JSON.parse(stripJson5('{ /* block */ extends: ["config:base",], automerge: false, }'));
    assert.deepEqual(parsed.extends, ['config:base']);
    assert.equal(parsed.automerge, false);
  });

  it('parses sample dependabot.yml and flags insecure-external-code-execution and high PR limit', () => {
    const buf = fs.readFileSync(path.join(SAMPLES, 'dependabot.yml'));
    const parsed = parseDepbotConfig(buf, 'dependabot.yml');
    assert.equal(parsed.meta.format, 'Dependabot Config');
    assert.equal(parsed.scheduleItems.length, 3);
    assert.ok(parsed.ruleItems.some((r) => r.kind === 'group' && r.name === 'dev-tooling'));
    assert.ok(parsed.ruleItems.some((r) => r.kind === 'ignore' && r.name === 'webpack'));
    const rules = new Set(parsed.findings.map((f) => f.rule));
    assert.ok(rules.has('DEPBOT-INSECURE-EXEC'));
    assert.ok(rules.has('DEPBOT-UNLIMITED-PRS'));
  });

  it('flags hardcoded Dependabot registry password and wildcard ignore', () => {
    const badYaml = [
      'version: 2',
      'registries:',
      '  corp:',
      '    type: npm-registry',
      '    url: https://npm.corp.internal',
      '    password: super-secret-plaintext-token',
      'updates:',
      '  - package-ecosystem: "npm"',
      '    directory: "/"',
      '    open-pull-requests-limit: 0',
      '    ignore:',
      '      - dependency-name: "*"',
    ].join('\n');
    const p = parseDepbotConfig(badYaml, 'dependabot.yml');
    const rules = new Set(p.findings.map((f) => f.rule));
    assert.ok(rules.has('DEPBOT-HARDCODED-SECRET'));
    assert.ok(rules.has('DEPBOT-NO-SCHEDULE'));
    assert.ok(rules.has('DEPBOT-PR-DISABLED'));
    assert.ok(rules.has('DEPBOT-WIDE-IGNORE'));
  });

  it('parses sample renovate.json and flags major automerge and branch automergeType', () => {
    const buf = fs.readFileSync(path.join(SAMPLES, 'renovate.json'));
    const parsed = parseDepbotConfig(buf, 'renovate.json');
    assert.equal(parsed.meta.format, 'Renovate Config (JSON)');
    assert.ok(parsed.ruleItems.length >= 4);
    const rules = new Set(parsed.findings.map((f) => f.rule));
    assert.ok(rules.has('RENOVATE-AUTOMERGE-MAJOR'));
    assert.ok(rules.has('RENOVATE-AUTOMERGE-BRANCH'));
  });

  it('parses sample renovate.json5 and flags automerge without minimumReleaseAge', () => {
    const buf = fs.readFileSync(path.join(SAMPLES, 'renovate.json5'));
    const parsed = parseDepbotConfig(buf, 'renovate.json5');
    assert.equal(parsed.meta.format, 'Renovate Config (JSON5)');
    assert.ok(parsed.findings.some((f) => f.rule === 'RENOVATE-NO-RELEASE-AGE'));
  });

  it('filters and paginates via DepbotViewModel and generates audit/diff/inventory exports', () => {
    const p1 = parseDepbotConfig(fs.readFileSync(path.join(SAMPLES, 'dependabot.yml')), 'dependabot.yml');
    const p2 = parseDepbotConfig(fs.readFileSync(path.join(SAMPLES, 'renovate.json')), 'renovate.json');
    const vm = new DepbotViewModel(p1, 'dependabot.yml', 900);
    assert.equal(vm.totalCount(), p1.rows.length);
    assert.ok(vm.setFilter({ kind: 'findings', text: 'pip' }) >= 1);
    assert.ok(vm.detail(1).name);

    const audit = buildAuditMarkdown([{ fileName: 'dependabot.yml', parsed: p1 }]);
    assert.ok(audit.includes('# Dependabot & Renovate Schedule & Automerge Risk Audit'));

    const diff = buildDiffMarkdown('dependabot.yml', p1, 'renovate.json', p2);
    assert.ok(diff.includes('Added Rules & Ecosystems'));

    const csv = buildInventoryCsv(p1);
    assert.ok(csv.startsWith('line,format,category,scope,name,value,security,risk,errors,warnings'));
    const md = buildInventoryMarkdown(p1, 'dependabot.yml');
    assert.ok(md.includes('# Dependabot & Renovate Inventory: dependabot.yml'));
  });

  it('builds strict CSP HTML without unsafe-inline', () => {
    const header = csp('vscode-resource:', 'def456');
    assert.ok(header.includes("default-src 'none'"));
    assert.ok(!header.includes('unsafe-inline'));
    const html = editorHtml({ cspSource: 'vscode-resource:', script: 'v.js', styleUri: 'v.css', title: 'dependabot.yml', nonce: 'def456' });
    assert.ok(html.includes('nonce="def456"'));
  });
});
