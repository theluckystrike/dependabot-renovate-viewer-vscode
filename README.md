# Dependabot & Renovate Viewer for VS Code

Inspect `.github/dependabot.yml`, `dependabot.yaml`, `renovate.json`, `renovate.json5` and `.renovaterc.json` in VS Code without calling the GitHub API, running Renovate CLI or making any network requests. Dependency update configs frequently hide `automerge: true` on major bumps, `automergeType: "branch"` bypassing pull request checks, `insecure-external-code-execution: allow`, missing `minimumReleaseAge` cooldowns, or hardcoded registry tokens. This extension parses Dependabot and Renovate configuration files statically in plain JavaScript with zero cloud calls.

![Dependabot & Renovate Viewer showing ecosystem schedule matrix, automerge and major-bump risk audit, group and ignore rules and static findings](images/screenshot.png)

## What it opens

- `.github/dependabot.yml` and `dependabot.yaml` update manifests (`package-ecosystem`, `directory`, `schedule.interval/day/time/timezone`, `open-pull-requests-limit`, `groups`, `ignore`, `allow`, `registries`, `insecure-external-code-execution`).
- `renovate.json`, `renovate.json5` and `.renovaterc.json` configs (`extends`, `schedule`, `automerge`, `automergeType`, `minimumReleaseAge`, `prConcurrentLimit`, `packageRules`, `ignoreDeps`, `ignorePaths`, `hostRules`).
- Any matching file via the Command Palette or Explorer context menu (Open in Dependabot & Renovate Viewer).
- Nothing to install, no Renovate or GitHub CLI invoked, no cloud or network calls.

## The free part

- Config summary bar: shows format (`Dependabot Config`, `Renovate Config (JSON5)`, or `Renovate Config (JSON)`), line count, entry count, schedule matrix rows, automerge risk checks, group/ignore rules, and static findings.
- Entries table: lists every ecosystem update block, registry, packageRule, or top-level setting with scope, schedule/value, risk posture, and finding status.
- Schedule Matrix view: maps every package ecosystem or Renovate rule to its directory/scope, cadence, and PR concurrency limits.
- Automerge & Risk Audit view: flags major-bump automerge, `automergeType: "branch"`, missing release-age cooldowns, `insecure-external-code-execution: allow`, hardcoded registry passwords/tokens, and disabled PR limits.
- Group & Ignore Rules view: summarizes Dependabot `groups`/`ignore`/`allow` rules and Renovate `packageRules`/`ignoreDeps`/`ignorePaths` in one table.

## The Pro tools, with 1 free try

Pro adds the audit, diff and export steps: generate a Markdown schedule matrix, automerge major-bump risk and group/ignore rules audit for one config file or a folder, compare two Dependabot or Renovate configs in Markdown, or export Markdown and CSV inventories locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain text

Monorepo `dependabot.yml` and `renovate.json5` files grow into hundreds of lines of nested `packageRules`, glob patterns and schedules, making it easy to miss an unguarded major automerge or an insecure external code execution flag. A local visual inspector puts the schedule matrix, automerge risk audit and group/ignore rules on one screen.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-dependabot-renovate-viewer/](https://vscode.zovo.one/extensions/zovo-dependabot-renovate-viewer/), browse all Zovo VS Code extensions at [vscode.zovo.one](https://vscode.zovo.one/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
