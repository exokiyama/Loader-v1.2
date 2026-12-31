import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|css|html)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test('Phase 5: All 3 required branding assets exist and are preserved', () => {
  const brandingDir = path.join(ROOT, 'public/assets/branding');
  const required = ['toji-hero.webp', 'yuji-accent.webp', 'zoro-accent.webp'];

  for (const file of required) {
    const filePath = path.join(brandingDir, file);
    assert.ok(fs.existsSync(filePath), `Missing branding asset: ${file}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 0, `Branding asset is empty: ${file}`);
  }
});

test('Phase 5: All local /assets/ references in src/ resolve to real files in public/', () => {
  const srcFiles = collectSourceFiles(path.join(ROOT, 'src'));
  const assetRegex = /["'`](?:\/assets\/[^"'`]+)["'`]/g;
  const referenced = new Set<string>();

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const matches = content.match(assetRegex) || [];
    for (const raw of matches) {
      const cleaned = raw.slice(1, -1);
      referenced.add(cleaned);
      const diskPath = path.join(ROOT, 'public', cleaned.replace(/^\//, ''));
      assert.ok(fs.existsSync(diskPath), `Broken asset ref ${cleaned} in ${path.relative(ROOT, file)}`);
    }
  }

  assert.ok(referenced.has('/assets/branding/toji-hero.webp'), 'toji-hero.webp must be rendered');
  assert.ok(referenced.has('/assets/branding/yuji-accent.webp'), 'yuji-accent.webp must be rendered');
  assert.ok(referenced.has('/assets/branding/zoro-accent.webp'), 'zoro-accent.webp must be rendered');
});

test('Phase 5: Dashboard shell, session view, and auth enforce polish and resilience safeguards', () => {
  const app = readText('src/App.tsx');
  const auth = readText('src/components/AuthPanel.tsx');
  const active = readText('src/components/ActiveSessionView.tsx');
  const config = readText('src/components/BotConfigPanel.tsx');
  const stats = readText('src/components/BotStatsWidget.tsx');
  const logs = readText('src/components/LogTerminal.tsx');
  const css = readText('src/index.css');
  const dialog = readText('src/components/ConfirmDialog.tsx');

  // App shell: loading skeleton, stale-poll guard, search & status filter, referrerPolicy
  assert.match(app, /isInitialLoading/, 'App must track initial loading state to avoid empty-state flash');
  assert.match(app, /fetchSeqRef/, 'App must guard out-of-order session polls');
  assert.match(app, /visibilitychange/, 'App must pause polling while tab is hidden');
  assert.match(app, /statusFilter/, 'App must provide status filtering');
  assert.match(app, /searchQuery/, 'App must provide profile search');
  assert.match(app, /tabular-nums/, 'App must use tabular numerals for metrics');
  assert.match(app, /referrerPolicy="no-referrer"/, 'App images must include referrerPolicy');
  assert.doesNotMatch(app, /xs:inline-block/, 'Must not use undeclared Tailwind xs: breakpoint');

  // AuthPanel: password toggle, validation, noValidate, referrerPolicy
  assert.match(auth, /showPassword/, 'AuthPanel must include password visibility toggle');
  assert.match(auth, /noValidate/, 'AuthPanel should use inline validation alert');
  assert.match(auth, /referrerPolicy="no-referrer"/, 'AuthPanel image must include referrerPolicy');

  // ActiveSessionView: Zoro artwork + transient reset on session switch + phone validation
  assert.match(active, /zoro-accent\.webp/, 'ActiveSessionView must render Zoro artwork');
  assert.match(active, /referrerPolicy="no-referrer"/, 'ActiveSessionView image must include referrerPolicy');
  assert.match(active, /setWsQr\(null\)/, 'ActiveSessionView must clear stale QR on session switch');
  assert.match(active, /ConfirmDialog/, 'ActiveSessionView must keep ConfirmDialog');
  assert.match(active, /<TemplateFilesManager sessionId=\{session\.id\}/, 'TemplateFilesManager must stay session-scoped');

  // BotConfigPanel: dirty state, URL scheme check, Enter-key support, referrerPolicy
  assert.match(config, /delaysDirty/, 'BotConfigPanel must indicate unsaved delay edits');
  assert.match(config, /htrDirty/, 'BotConfigPanel must indicate unsaved HTR edits');
  assert.match(config, /parsed\.protocol !== 'http:'/, 'BotConfigPanel must validate image URL scheme');
  assert.match(config, /referrerPolicy="no-referrer"/, 'LeakImageThumbnail must include referrerPolicy');

  // Stats, Logs, CSS, ConfirmDialog
  assert.match(stats, /tabular-nums/, 'BotStatsWidget must use tabular numerals');
  assert.match(logs, /isLoadingLogs/, 'LogTerminal must handle initial loading state');
  assert.match(logs, /stickToBottomRef/, 'LogTerminal must avoid hijacking scroll when reading history');
  assert.match(logs, /Clear Filters/, 'LogTerminal must differentiate filtered-empty state');
  assert.match(css, /prefers-reduced-motion/, 'Global CSS must respect prefers-reduced-motion');
  assert.match(dialog, /cancelBtnRef/, 'ConfirmDialog must focus safe cancel button on open');
});

test('Phase 5: TemplateFilesManager remains strictly session-scoped with unsaved tracking', () => {
  const tmpl = readText('src/components/TemplateFilesManager.tsx');

  assert.match(tmpl, /api\.templates\.listForSession/, 'Must fetch session-scoped templates');
  assert.match(tmpl, /api\.templates\.uploadForSession/, 'Must save session-scoped templates');
  assert.match(tmpl, /api\.templates\.removeForSession/, 'Must reset session-scoped templates');
  assert.doesNotMatch(tmpl, /\/api\/templates\/upload/, 'Must not call global template upload endpoint');
  assert.match(tmpl, /ConfirmDialog/, 'Must keep ConfirmDialog for Reset to Default');
  assert.match(tmpl, /isDirty/, 'Must indicate unsaved editor changes');
  assert.match(tmpl, /Discard Changes/, 'Must allow discarding unsaved template edits');
});

test('Phase 5: Protected files and Phase 6 style reference remain intact', () => {
  const pkg = JSON.parse(readText('package.json'));
  assert.equal(pkg.dependencies?.['@whiskeysockets/baileys'], '^7.0.0-rc13', 'Baileys package range must be preserved');

  const installedBaileys = JSON.parse(readText('node_modules/@whiskeysockets/baileys/package.json'));
  assert.equal(installedBaileys.version, '7.3.1', 'Resolved Baileys version must remain 7.3.1');
  const baileysMessages = readText('node_modules/@whiskeysockets/baileys/lib/Utils/messages.js');
  assert.match(baileysMessages, /prepareChatThemeMessage/, 'Installed Baileys build must include chat theme compatibility patch');
  const baileysDefaults = readText('node_modules/@whiskeysockets/baileys/lib/Defaults/index.js');
  assert.match(baileysDefaults, /chat-wallpaper-image/, 'Installed Baileys build must register the chat wallpaper media type');
  const baileysMessages = readText('node_modules/@whiskeysockets/baileys/lib/Utils/messages.js');
  assert.match(baileysMessages, /prepareChatThemeMessage/, 'Installed Baileys build must include chat theme message support');

  const bunLockPath = path.join(ROOT, 'bun.lock');
  assert.ok(fs.existsSync(bunLockPath), 'bun.lock must exist');
  assert.ok(fs.statSync(bunLockPath).size > 0, 'bun.lock must not be empty');

  const dataDir = path.join(ROOT, 'data');
  const dataEntries = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).sort() : [];
  assert.ok(
    dataEntries.every(name => ['hater.txt', 'htr.txt', 'lpc.txt', 'ment.txt', 'mon.txt'].includes(name)),
    'data/ must not contain unexpected generated files'
  );
  assert.ok(!fs.existsSync(path.join(dataDir, 'supabase_db.json')), 'Must not create data/supabase_db.json');

  const stylesRef = path.join(ROOT, 'public/assets/aistudio/styles_9d2ae2e7.txt');
  assert.ok(fs.existsSync(stylesRef), 'Phase 6 styles reference attachment must be preserved');
});
