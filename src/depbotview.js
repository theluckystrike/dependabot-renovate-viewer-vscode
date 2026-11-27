'use strict';
// Offline parser and static auditor for .github/dependabot.yml, renovate.json and renovate.json5.
// Pure JavaScript, zero network or child_process calls.

function detectFormat(text, fileName) {
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.json5')) return 'Renovate Config (JSON5)';
  if (lower.includes('renovate') || lower.endsWith('.json')) return 'Renovate Config (JSON)';
  if (/^\s*updates\s*:/m.test(text) || lower.includes('dependabot')) return 'Dependabot Config';
  return String(text || '').trim().startsWith('{') ? 'Renovate Config (JSON)' : 'Dependabot Config';
}

function stripJson5(src) {
  let out = '';
  let inStr = null;
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < src.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === inStr) inStr = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      out += '"';
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  // Remove trailing commas before } or ] and quote bare keys
  let cleaned = out.replace(/,\s*([}\]])/g, '$1');
  cleaned = cleaned.replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$-]*)(\s*:)/g, '$1"$2"$3');
  return cleaned;
}

function stripYamlScalar(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  const hashIdx = s.indexOf(' #');
  if (hashIdx >= 0) s = s.slice(0, hashIdx).trim();
  return s;
}

function parseDependabotYaml(text) {
  const lines = text.split(/\r?\n/);
  const updates = [];
  const registries = [];
  let section = '';
  let curUpdate = null;
  let curSub = '';
  let curGroup = null;
  let curIgnore = null;
  let curRegistry = null;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const lineNum = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = raw.match(/^(\s*)/)[1].length;

    if (indent === 0) {
      const m = trimmed.match(/^([A-Za-z0-9_-]+)\s*:/);
      if (m) {
        section = m[1];
        curUpdate = null;
        curSub = '';
        curRegistry = null;
      }
      continue;
    }

    if (section === 'registries') {
      if (indent === 2 && trimmed.endsWith(':')) {
        curRegistry = { name: trimmed.slice(0, -1).trim(), line: lineNum, props: {}, rawLines: [raw] };
        registries.push(curRegistry);
      } else if (curRegistry && indent >= 4) {
        curRegistry.rawLines.push(raw);
        const kv = trimmed.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
        if (kv) curRegistry.props[kv[1]] = stripYamlScalar(kv[2]);
      }
      continue;
    }

    if (section === 'updates') {
      if (/^-\s+/.test(trimmed) && indent <= 2) {
        curUpdate = {
          line: lineNum,
          ecosystem: '',
          directory: '/',
          schedule: {},
          openPrLimit: null,
          insecureExec: '',
          versioningStrategy: '',
          groups: [],
          ignores: [],
          allows: [],
          reviewers: [],
          rawLines: [raw],
        };
        updates.push(curUpdate);
        curSub = '';
        curGroup = null;
        curIgnore = null;
        const firstKv = trimmed.slice(1).trim().match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
        if (firstKv) {
          const k = firstKv[1];
          const v = stripYamlScalar(firstKv[2]);
          if (k === 'package-ecosystem') curUpdate.ecosystem = v;
          else if (k === 'directory') curUpdate.directory = v;
        }
        continue;
      }

      if (!curUpdate) continue;
      curUpdate.rawLines.push(raw);

      if (indent === 4) {
        const kv = trimmed.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
        if (kv) {
          const k = kv[1];
          const v = stripYamlScalar(kv[2]);
          curSub = k;
          curGroup = null;
          curIgnore = null;
          if (k === 'package-ecosystem') curUpdate.ecosystem = v;
          else if (k === 'directory') curUpdate.directory = v;
          else if (k === 'open-pull-requests-limit') curUpdate.openPrLimit = Number(v);
          else if (k === 'insecure-external-code-execution') curUpdate.insecureExec = v;
          else if (k === 'versioning-strategy') curUpdate.versioningStrategy = v;
        }
        continue;
      }

      if (indent >= 6) {
        if (curSub === 'schedule') {
          const kv = trimmed.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
          if (kv) curUpdate.schedule[kv[1]] = stripYamlScalar(kv[2]);
        } else if (curSub === 'directories' && trimmed.startsWith('- ')) {
          curUpdate.directory = curUpdate.directory === '/' ? stripYamlScalar(trimmed.slice(2)) : `${curUpdate.directory}, ${stripYamlScalar(trimmed.slice(2))}`;
        } else if (curSub === 'reviewers' && trimmed.startsWith('- ')) {
          curUpdate.reviewers.push(stripYamlScalar(trimmed.slice(2)));
        } else if (curSub === 'groups') {
          if (indent === 6 && trimmed.endsWith(':')) {
            curGroup = { name: trimmed.slice(0, -1).trim(), line: lineNum, patterns: [], updateTypes: [] };
            curUpdate.groups.push(curGroup);
          } else if (curGroup) {
            if (trimmed.startsWith('- ')) {
              curGroup.patterns.push(stripYamlScalar(trimmed.slice(2)));
            } else {
              const kv = trimmed.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
              if (kv && kv[2].trim().startsWith('[')) {
                const items = kv[2].trim().slice(1, -1).split(',').map(stripYamlScalar).filter(Boolean);
                if (kv[1] === 'update-types') curGroup.updateTypes.push(...items);
                else curGroup.patterns.push(...items);
              }
            }
          }
        } else if (curSub === 'ignore') {
          if (trimmed.startsWith('- ')) {
            curIgnore = { line: lineNum, dependency: '', versions: [], updateTypes: [] };
            curUpdate.ignores.push(curIgnore);
            const kv = trimmed.slice(2).match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
            if (kv && kv[1] === 'dependency-name') curIgnore.dependency = stripYamlScalar(kv[2]);
          } else if (curIgnore) {
            const kv = trimmed.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
            if (kv) {
              if (kv[1] === 'dependency-name') curIgnore.dependency = stripYamlScalar(kv[2]);
              else if (kv[1] === 'update-types' && kv[2].includes('[')) {
                curIgnore.updateTypes = kv[2].trim().slice(1, -1).split(',').map(stripYamlScalar).filter(Boolean);
              }
            } else if (trimmed.startsWith('- ')) {
              curIgnore.updateTypes.push(stripYamlScalar(trimmed.slice(2)));
            }
          }
        } else if (curSub === 'allow' && trimmed.startsWith('- ')) {
          curUpdate.allows.push(stripYamlScalar(trimmed.slice(2)));
        }
      }
    }
  }

  return { updates, registries };
}

function parseDepbotConfig(bufOrStr, fileName = 'dependabot.yml') {
  const text = Buffer.isBuffer(bufOrStr) ? bufOrStr.toString('utf8') : String(bufOrStr || '');
  const lines = text.split(/\r?\n/);
  const format = detectFormat(text, fileName);

  const rows = [];
  const scheduleItems = [];
  const riskItems = [];
  const ruleItems = [];
  const findings = [];

  function addFinding(severity, category, rule, line, target, message, rowRef) {
    const f = { severity, category, rule, line, target, message };
    findings.push(f);
    if (rowRef) {
      rowRef.findings.push(f);
      if (severity === 'error') rowRef.errorCount += 1;
      else rowRef.warningCount += 1;
      rowRef.risk = rowRef.errorCount > 0 ? 'error' : (rowRef.warningCount > 0 ? 'warning' : 'ok');
    }
  }

  function lineOfNeedle(needle) {
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes(needle)) return i + 1;
    }
    return 1;
  }

  if (format === 'Dependabot Config') {
    const { updates, registries } = parseDependabotYaml(text);

    for (const u of updates) {
      const eco = u.ecosystem || 'unknown';
      const schedStr = [u.schedule.interval || 'unset', u.schedule.day, u.schedule.time, u.schedule.timezone].filter(Boolean).join(' ');
      const prLim = u.openPrLimit != null && Number.isFinite(u.openPrLimit) ? String(u.openPrLimit) : 'default (5)';

      const row = {
        index: rows.length + 1,
        line: u.line,
        name: `${eco} (${u.directory})`,
        scope: 'updates',
        kind: 'schedule',
        value: `${schedStr} · PR limit ${prLim}`,
        security: u.insecureExec === 'allow' ? 'insecure-exec' : 'standard',
        badge: 'dependabot',
        risk: 'ok',
        errorCount: 0,
        warningCount: 0,
        raw: u.rawLines.join('\n'),
        findings: [],
        attrs: [
          { key: 'Format', value: format },
          { key: 'Ecosystem', value: eco },
          { key: 'Directory', value: u.directory },
          { key: 'Schedule', value: schedStr },
          { key: 'Open PR Limit', value: prLim },
          ...(u.versioningStrategy ? [{ key: 'Versioning Strategy', value: u.versioningStrategy }] : []),
          ...(u.insecureExec ? [{ key: 'External Code Exec', value: u.insecureExec }] : []),
          { key: 'Groups', value: String(u.groups.length) },
          { key: 'Ignores', value: String(u.ignores.length) },
          { key: 'Line', value: String(u.line) },
        ],
      };
      rows.push(row);

      scheduleItems.push({
        line: u.line,
        ecosystem: eco,
        directory: u.directory,
        schedule: schedStr,
        limits: `open-pull-requests-limit: ${prLim}`,
      });

      if (!u.schedule.interval) {
        const msg = `Update block ${eco} (${u.directory}) has no schedule.interval configured.`;
        riskItems.push({ line: u.line, target: row.name, check: 'Schedule', status: 'warning', detail: msg });
        addFinding('warning', 'Schedule', 'DEPBOT-NO-SCHEDULE', u.line, row.name, msg, row);
      }

      if (u.insecureExec === 'allow') {
        const msg = `insecure-external-code-execution: allow lets untrusted package scripts run during Dependabot updates for ${eco}.`;
        riskItems.push({ line: u.line, target: row.name, check: 'Code Execution', status: 'error', detail: msg });
        addFinding('error', 'Security', 'DEPBOT-INSECURE-EXEC', u.line, row.name, msg, row);
      }

      if (u.openPrLimit === 0) {
        const msg = `open-pull-requests-limit: 0 disables version update PRs for ${eco} (only security alerts remain).`;
        riskItems.push({ line: u.line, target: row.name, check: 'PR Limit', status: 'warning', detail: msg });
        addFinding('warning', 'Maintenance', 'DEPBOT-PR-DISABLED', u.line, row.name, msg, row);
      } else if (u.openPrLimit != null && u.openPrLimit > 20) {
        const msg = `open-pull-requests-limit=${u.openPrLimit} for ${eco} can flood CI runners; consider grouping updates.`;
        riskItems.push({ line: u.line, target: row.name, check: 'PR Limit', status: 'warning', detail: msg });
        addFinding('warning', 'Noise', 'DEPBOT-UNLIMITED-PRS', u.line, row.name, msg, row);
      }

      for (const g of u.groups) {
        ruleItems.push({
          line: g.line,
          kind: 'group',
          scope: `${eco} (${u.directory})`,
          name: g.name,
          detail: `patterns: ${g.patterns.join(', ') || '*'}${g.updateTypes.length ? ` · types: ${g.updateTypes.join(', ')}` : ''}`,
        });
      }

      for (const ig of u.ignores) {
        ruleItems.push({
          line: ig.line,
          kind: 'ignore',
          scope: `${eco} (${u.directory})`,
          name: ig.dependency || '(unnamed)',
          detail: ig.updateTypes.length ? `types: ${ig.updateTypes.join(', ')}` : 'all versions ignored',
        });
        if (ig.dependency === '*' && !ig.updateTypes.length) {
          const msg = `Wildcard ignore "*" on ${eco} blocks all dependency updates.`;
          riskItems.push({ line: ig.line, target: row.name, check: 'Ignore Scope', status: 'warning', detail: msg });
          addFinding('warning', 'Rules', 'DEPBOT-WIDE-IGNORE', ig.line, row.name, msg, row);
        }
      }
    }

    for (const reg of registries) {
      const p = reg.props;
      const pw = p.password || p.token || '';
      const hardcoded = pw && !pw.includes('${{') && !pw.startsWith('$');
      const row = {
        index: rows.length + 1,
        line: reg.line,
        name: `registry:${reg.name}`,
        scope: 'registries',
        kind: 'risk',
        value: `${p.type || 'registry'} · ${p.url || ''}`,
        security: hardcoded ? 'hardcoded-secret' : 'secret-ref',
        badge: 'registry',
        risk: 'ok',
        errorCount: 0,
        warningCount: 0,
        raw: reg.rawLines.join('\n'),
        findings: [],
        attrs: [
          { key: 'Registry', value: reg.name },
          { key: 'Type', value: p.type || 'unknown' },
          { key: 'URL', value: p.url || '' },
          { key: 'Line', value: String(reg.line) },
        ],
      };
      rows.push(row);
      if (hardcoded) {
        const msg = `Registry ${reg.name} contains a hardcoded password or token instead of \${{ secrets.* }}.`;
        riskItems.push({ line: reg.line, target: reg.name, check: 'Registry Secret', status: 'error', detail: msg });
        addFinding('error', 'Secrets', 'DEPBOT-HARDCODED-SECRET', reg.line, reg.name, msg, row);
      }
    }
  } else {
    // Renovate JSON / JSON5
    let data;
    try {
      data = JSON.parse(stripJson5(text));
    } catch (e) {
      throw new Error(`Invalid Renovate JSON/JSON5 in ${fileName}: ${e.message}`);
    }

    const globalSchedule = Array.isArray(data.schedule) ? data.schedule.join('; ') : (data.schedule || 'default (at any time)');
    const globalMinAge = data.minimumReleaseAge || (data.stabilityDays ? `${data.stabilityDays} days` : '');
    const globalPrLimit = data.prConcurrentLimit != null ? String(data.prConcurrentLimit) : 'default';

    // Top-level summary row
    const topRow = {
      index: rows.length + 1,
      line: 1,
      name: 'renovate-root',
      scope: 'root',
      kind: 'schedule',
      value: `extends=${Array.isArray(data.extends) ? data.extends.join(', ') : 'none'} · schedule=${globalSchedule}`,
      security: data.automerge === true ? 'global-automerge' : 'standard',
      badge: 'renovate',
      risk: 'ok',
      errorCount: 0,
      warningCount: 0,
      raw: JSON.stringify({
        extends: data.extends,
        schedule: data.schedule,
        automerge: data.automerge,
        automergeType: data.automergeType,
        minimumReleaseAge: data.minimumReleaseAge,
        prConcurrentLimit: data.prConcurrentLimit,
      }, null, 2),
      findings: [],
      attrs: [
        { key: 'Format', value: format },
        { key: 'Extends', value: Array.isArray(data.extends) ? data.extends.join(', ') : 'none' },
        { key: 'Schedule', value: globalSchedule },
        { key: 'Global Automerge', value: String(Boolean(data.automerge)) },
        { key: 'Automerge Type', value: String(data.automergeType || 'pr') },
        { key: 'Minimum Release Age', value: globalMinAge || 'unset' },
        { key: 'PR Concurrent Limit', value: globalPrLimit },
      ],
    };
    rows.push(topRow);

    scheduleItems.push({
      line: 1,
      ecosystem: 'all managers (root)',
      directory: 'repo-wide',
      schedule: globalSchedule,
      limits: `prConcurrentLimit: ${globalPrLimit}`,
    });

    if (data.automerge === true) {
      const lineNum = lineOfNeedle('automerge');
      const msg = 'Global automerge: true enables automatic merging for all updates including major version bumps.';
      riskItems.push({ line: lineNum, target: 'renovate-root', check: 'Global Automerge', status: 'error', detail: msg });
      addFinding('error', 'Automerge', 'RENOVATE-AUTOMERGE-MAJOR', lineNum, 'renovate-root', msg, topRow);
    }

    if (data.automergeType === 'branch') {
      const lineNum = lineOfNeedle('automergeType');
      const msg = 'automergeType: "branch" pushes directly to the base branch without opening a pull request.';
      riskItems.push({ line: lineNum, target: 'renovate-root', check: 'Branch Automerge', status: 'warning', detail: msg });
      addFinding('warning', 'Automerge', 'RENOVATE-AUTOMERGE-BRANCH', lineNum, 'renovate-root', msg, topRow);
    }

    if (data.automerge === true && !globalMinAge) {
      const lineNum = lineOfNeedle('automerge');
      const msg = 'Automerge is enabled without minimumReleaseAge cooldown to guard against supply-chain compromises.';
      riskItems.push({ line: lineNum, target: 'renovate-root', check: 'Release Cooldown', status: 'warning', detail: msg });
      addFinding('warning', 'Supply Chain', 'RENOVATE-NO-RELEASE-AGE', lineNum, 'renovate-root', msg, topRow);
    }

    const rules = Array.isArray(data.packageRules) ? data.packageRules : [];
    rules.forEach((rule, idx) => {
      const label = rule.groupName || (Array.isArray(rule.matchPackageNames) ? rule.matchPackageNames.join(', ') : null)
        || (Array.isArray(rule.matchPackagePatterns) ? rule.matchPackagePatterns.join(', ') : null)
        || (Array.isArray(rule.matchManagers) ? rule.matchManagers.join(', ') : null)
        || `packageRule[${idx}]`;
      const lineNum = lineOfNeedle(rule.groupName || (Array.isArray(rule.matchPackageNames) && rule.matchPackageNames[0]) || 'packageRules');
      const updateTypes = Array.isArray(rule.matchUpdateTypes) ? rule.matchUpdateTypes : [];
      const sched = Array.isArray(rule.schedule) ? rule.schedule.join('; ') : (rule.schedule || globalSchedule);
      const isMajorAutomerge = rule.automerge === true && (!updateTypes.length || updateTypes.includes('major'));
      const isBranchAutomerge = rule.automergeType === 'branch';
      const ruleMinAge = rule.minimumReleaseAge || globalMinAge;

      const row = {
        index: rows.length + 1,
        line: lineNum,
        name: label,
        scope: 'packageRules',
        kind: rule.automerge ? 'risk' : 'rule',
        value: `${updateTypes.length ? updateTypes.join('/') : 'all'} · automerge=${Boolean(rule.automerge)}${rule.enabled === false ? ' · disabled' : ''}`,
        security: isMajorAutomerge ? 'automerge-major' : (rule.automerge ? 'automerge-scoped' : 'manual-pr'),
        badge: rule.groupName ? 'group' : 'rule',
        risk: 'ok',
        errorCount: 0,
        warningCount: 0,
        raw: JSON.stringify(rule, null, 2),
        findings: [],
        attrs: [
          { key: 'Rule', value: label },
          { key: 'Update Types', value: updateTypes.join(', ') || 'all' },
          { key: 'Automerge', value: String(Boolean(rule.automerge)) },
          { key: 'Automerge Type', value: String(rule.automergeType || data.automergeType || 'pr') },
          { key: 'Schedule', value: sched },
          { key: 'Minimum Release Age', value: ruleMinAge || 'unset' },
          { key: 'Line', value: String(lineNum) },
        ],
      };
      rows.push(row);

      if (rule.schedule) {
        scheduleItems.push({
          line: lineNum,
          ecosystem: label,
          directory: Array.isArray(rule.matchFileNames) ? rule.matchFileNames.join(', ') : 'matched packages',
          schedule: sched,
          limits: rule.prPriority != null ? `prPriority: ${rule.prPriority}` : 'inherited',
        });
      }

      ruleItems.push({
        line: lineNum,
        kind: rule.enabled === false ? 'ignore' : (rule.groupName ? 'group' : 'packageRule'),
        scope: Array.isArray(rule.matchManagers) ? rule.matchManagers.join(', ') : 'all managers',
        name: label,
        detail: `types: ${updateTypes.join(', ') || 'all'} · automerge: ${Boolean(rule.automerge)}`,
      });

      if (isMajorAutomerge) {
        const msg = `Rule "${label}" allows automerge on major version bumps. Restrict matchUpdateTypes to ["minor", "patch"].`;
        riskItems.push({ line: lineNum, target: label, check: 'Major Automerge', status: 'error', detail: msg });
        addFinding('error', 'Automerge', 'RENOVATE-AUTOMERGE-MAJOR', lineNum, label, msg, row);
      } else if (rule.automerge === true && !ruleMinAge) {
        const msg = `Rule "${label}" enables automerge without minimumReleaseAge cooldown.`;
        riskItems.push({ line: lineNum, target: label, check: 'Release Cooldown', status: 'warning', detail: msg });
        addFinding('warning', 'Supply Chain', 'RENOVATE-NO-RELEASE-AGE', lineNum, label, msg, row);
      }

      if (isBranchAutomerge) {
        const msg = `Rule "${label}" uses automergeType: "branch", bypassing PR review.`;
        riskItems.push({ line: lineNum, target: label, check: 'Branch Automerge', status: 'warning', detail: msg });
        addFinding('warning', 'Automerge', 'RENOVATE-AUTOMERGE-BRANCH', lineNum, label, msg, row);
      }
    });

    for (const dep of (Array.isArray(data.ignoreDeps) ? data.ignoreDeps : [])) {
      const lineNum = lineOfNeedle(String(dep));
      ruleItems.push({ line: lineNum, kind: 'ignore', scope: 'ignoreDeps', name: String(dep), detail: 'Dependency ignored globally' });
    }
    for (const p of (Array.isArray(data.ignorePaths) ? data.ignorePaths : [])) {
      const lineNum = lineOfNeedle(String(p));
      ruleItems.push({ line: lineNum, kind: 'ignore', scope: 'ignorePaths', name: String(p), detail: 'Path excluded from scanning' });
    }

    for (const hr of (Array.isArray(data.hostRules) ? data.hostRules : [])) {
      const tok = hr.token || hr.password || '';
      if (tok && typeof tok === 'string' && !tok.startsWith('{{') && !hr.encrypted) {
        const lineNum = lineOfNeedle(hr.matchHost || 'hostRules');
        const msg = `hostRules entry for ${hr.matchHost || 'host'} contains an unencrypted token or password. Use encrypted or secrets.`;
        riskItems.push({ line: lineNum, target: hr.matchHost || 'hostRules', check: 'Host Token', status: 'error', detail: msg });
        addFinding('error', 'Secrets', 'RENOVATE-HARDCODED-TOKEN', lineNum, hr.matchHost || 'hostRules', msg, topRow);
      }
    }
  }

  const findingErrors = findings.filter((f) => f.severity === 'error').length;
  const findingWarnings = findings.filter((f) => f.severity === 'warning').length;

  return {
    meta: {
      format,
      fileName,
    },
    totalLines: lines.length,
    rows,
    scheduleItems,
    riskItems,
    ruleItems,
    findings,
    stats: {
      rowCount: rows.length,
      scheduleCount: scheduleItems.length,
      riskCount: riskItems.length,
      ruleCount: ruleItems.length,
      findingErrors,
      findingWarnings,
    },
  };
}

function buildAuditMarkdown(entries) {
  const out = ['# Dependabot & Renovate Schedule & Automerge Risk Audit', ''];
  let totalErrors = 0;
  let totalWarnings = 0;
  for (const e of entries) {
    totalErrors += e.parsed.stats.findingErrors;
    totalWarnings += e.parsed.stats.findingWarnings;
  }
  out.push(`- **Files audited:** ${entries.length}`);
  out.push(`- **Errors:** ${totalErrors}`);
  out.push(`- **Warnings:** ${totalWarnings}`);
  out.push('');

  for (const e of entries) {
    const p = e.parsed;
    out.push(`## ${e.fileName} (${p.meta.format})`);
    out.push('');
    out.push(`- Parsed entries: ${p.stats.rowCount}`);
    out.push(`- Schedule matrix entries: ${p.stats.scheduleCount}`);
    out.push(`- Automerge & risk checks: ${p.stats.riskCount}`);
    out.push(`- Group & ignore rules: ${p.stats.ruleCount}`);
    out.push('');
    if (p.findings.length) {
      out.push('| Severity | Rule | Line | Target | Finding |');
      out.push('| :--- | :--- | ---: | :--- | :--- |');
      for (const f of p.findings) {
        out.push(`| ${f.severity.toUpperCase()} | \`${f.rule}\` | ${f.line} | \`${f.target}\` | ${f.message.replace(/\|/g, '\\|')} |`);
      }
      out.push('');
    } else {
      out.push('No static schedule or automerge risk findings detected.');
      out.push('');
    }
  }
  return out.join('\n');
}

function buildDiffMarkdown(leftName, leftParsed, rightName, rightParsed) {
  const lMap = new Map(leftParsed.rows.map((r) => [r.name, r.value]));
  const rMap = new Map(rightParsed.rows.map((r) => [r.name, r.value]));
  const allKeys = Array.from(new Set([...lMap.keys(), ...rMap.keys()])).sort();

  const added = [];
  const removed = [];
  const changed = [];
  for (const k of allKeys) {
    if (!lMap.has(k)) added.push({ key: k, right: rMap.get(k) });
    else if (!rMap.has(k)) removed.push({ key: k, left: lMap.get(k) });
    else if (lMap.get(k) !== rMap.get(k)) changed.push({ key: k, left: lMap.get(k), right: rMap.get(k) });
  }

  const out = [
    `# Dependabot & Renovate Config Diff: ${leftName} vs ${rightName}`,
    '',
    `- **Added:** ${added.length}`,
    `- **Removed:** ${removed.length}`,
    `- **Changed:** ${changed.length}`,
    `- **Findings:** ${leftParsed.findings.length} (${leftName}) vs ${rightParsed.findings.length} (${rightName})`,
    '',
  ];

  if (changed.length) {
    out.push('## Changed Rules & Ecosystems', '', '| Entry | Baseline | Target |', '| :--- | :--- | :--- |');
    for (const c of changed) out.push(`| \`${c.key}\` | \`${c.left}\` | \`${c.right}\` |`);
    out.push('');
  }
  if (added.length) {
    out.push('## Added Rules & Ecosystems', '', '| Entry | Value |', '| :--- | :--- |');
    for (const a of added) out.push(`| \`${a.key}\` | \`${a.right}\` |`);
    out.push('');
  }
  if (removed.length) {
    out.push('## Removed Rules & Ecosystems', '', '| Entry | Previous Value |', '| :--- | :--- |');
    for (const r of removed) out.push(`| \`${r.key}\` | \`${r.left}\` |`);
    out.push('');
  }
  if (!changed.length && !added.length && !removed.length) {
    out.push('No ecosystem, schedule or rule differences found.');
  }
  return out.join('\n');
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildInventoryCsv(parsed) {
  const lines = ['line,format,category,scope,name,value,security,risk,errors,warnings'];
  for (const r of parsed.rows) {
    lines.push([
      r.line,
      parsed.meta.format,
      r.kind,
      r.scope,
      r.name,
      r.value,
      r.security,
      r.risk,
      r.errorCount,
      r.warningCount,
    ].map(csvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function buildInventoryMarkdown(parsed, fileName) {
  const out = [
    `# Dependabot & Renovate Inventory: ${fileName}`,
    '',
    `- **Format:** ${parsed.meta.format}`,
    `- **Entries:** ${parsed.stats.rowCount}`,
    `- **Errors:** ${parsed.stats.findingErrors}`,
    `- **Warnings:** ${parsed.stats.findingWarnings}`,
    '',
    '| Line | Scope | Name | Summary | Security | Risk |',
    '| ---: | :--- | :--- | :--- | :--- | :--- |',
  ];
  for (const r of parsed.rows) {
    out.push(`| ${r.line} | ${r.scope} | \`${r.name}\` | \`${r.value.replace(/\|/g, '\\|')}\` | ${r.security} | ${r.risk} |`);
  }
  out.push('');
  return out.join('\n');
}

module.exports = {
  detectFormat,
  stripJson5,
  parseDepbotConfig,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildInventoryMarkdown,
};
