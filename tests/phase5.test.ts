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

  assert.match(app, /isInitialLoading/);
  assert.match(app, /fetchSeqRef/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /statusFilter/);
  assert.match(app, /searchQuery/);
  assert.match(app, /tabular-nums/);
  assert.match(app, /referrerPolicy="no-referrer"/);
  assert.doesNotMatch(app, /xs:inline-block/);

  assert.match(auth, /showPassword/);
  assert.match(auth, /noValidate/);
  assert.match(auth, /referrerPolicy="no-referrer"/);

  assert.match(active, /zoro-accent\.webp/);
  assert.match(active, /referrerPolicy="no-referrer"/);
  assert.match(active, /setWsQr\(null\)/);
  assert.match(active, /ConfirmDialog/);
  assert.match(active, /<TemplateFilesManager sessionId=\{session\.id\}/);

  assert.match(config, /delaysDirty/);
  assert.match(config, /htrDirty/);
  assert.match(config, /parsed\.protocol !== 'http:'/);
  assert.match(config, /referrerPolicy="no-referrer"/);

  assert.match(stats, /tabular-nums/);
  assert.match(logs, /isLoadingLogs/);
  assert.match(logs, /stickToBottomRef/);
  assert.match(logs, /Clear Filters/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(dialog, /cancelBtnRef/);
});

test('Phase 5: TemplateFilesManager remains strictly session-scoped with unsaved tracking', () => {
  const tmpl = readText('src/components/TemplateFilesManager.tsx');

  assert.match(tmpl, /api\.templates\.listForSession/);
  assert.match(tmpl, /api\.templates\.uploadForSession/);
  assert.match(tmpl, /api\.templates\.removeForSession/);
  assert.doesNotMatch(tmpl, /\/api\/templates\/upload/);
  assert.match(tmpl, /ConfirmDialog/);
  assert.match(tmpl, /isDirty/);
  assert.match(tmpl, /Discard Changes/);
});

test('Phase 5: Protected files and official Baileys shared chat themes remain intact', () => {
  const pkg = JSON.parse(readText('package.json'));
  assert.equal(pkg.dependencies?.['@whiskeysockets/baileys'], '^7.3.1', 'Official Baileys chat theme API version must be preserved');

  const installedBaileys = JSON.parse(readText('node_modules/@whiskeysockets/baileys/package.json'));
  assert.equal(installedBaileys.version, '7.3.1', 'Resolved Baileys version must remain 7.3.1');
  const baileysMessages = readText('node_modules/@whiskeysockets/baileys/lib/Utils/messages.js');
  assert.match(baileysMessages, /prepareChatThemeMessage/, 'Installed official Baileys build must include chat theme message preparation');
  const baileysDefaults = readText('node_modules/@whiskeysockets/baileys/lib/Defaults/index.js');
  assert.match(baileysDefaults, /chat-wallpaper-image/, 'Installed official Baileys build must register the chat wallpaper media type');

  const packageScripts = pkg.scripts || {};
  assert.ok(!packageScripts.postinstall?.includes('patch-baileys-chat-theme'), 'Obsolete custom chat theme patch must not run');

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
