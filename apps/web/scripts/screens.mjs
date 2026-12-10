// Screenshot matrix for visual checks (spec §8.4). Signs in through the mock GitHub
// ("Sign in with GitHub"), then for each page × viewport × colour scheme saves a full-page
// PNG and reports console errors and horizontal overflow (scrollWidth > innerWidth).
// A 375×740 overflow check runs for every page too (no screenshot). Output goes to --out,
// a scratch folder, never the repo. Exits 1 when any page logged an error or overflowed.
//
//   node apps/web/scripts/screens.mjs --base http://localhost:3831 --out "$TMPDIR/shots" \
//     --pages /overview,/prs,/dev/kit [--viewports 1440,390] [--schemes light,dark] [--no-sign-in]
//
// Needs a running web app (next start, on a scratch database such as revo_rate; port 3830, the dev
// server on revo_dev, is refused) and, unless --no-sign-in, the mock GitHub on 4830.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];
const OVERFLOW_CHECK = { width: 375, height: 740 };

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:3831' },
    out: { type: 'string' },
    pages: { type: 'string', default: '/overview' },
    viewports: { type: 'string' },
    schemes: { type: 'string', default: 'light,dark' },
    'no-sign-in': { type: 'boolean', default: false },
  },
});

if (!values.out) {
  console.error('--out <scratch folder> is required (never a folder inside the repo).');
  process.exit(1);
}
const base = values.base.replace(/\/$/, '');
// The user's dev server (3830) runs on revo_dev, their real data: signing in there writes User and
// RepoAccess rows. Screenshots run on a production build on a scratch database (spec §0).
if (new URL(base).port === '3830') {
  console.error(
    'Refusing --base on port 3830: that is the dev server on revo_dev (real data). Use a next start on revo_rate.',
  );
  process.exit(1);
}
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const pages = values.pages
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);
const widths = values.viewports?.split(',').map((w) => Number(w.trim()));
const viewports = widths ? VIEWPORTS.filter((v) => widths.includes(v.width)) : VIEWPORTS;
const schemes = values.schemes.split(',').map((s) => s.trim());
if (schemes.some((s) => s !== 'light' && s !== 'dark')) {
  console.error('--schemes takes light, dark or both.');
  process.exit(1);
}

/** "/prs?blockers=yes" → "prs_blockers-yes" */
const slug = (page) =>
  page
    .replace(/^\//, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '') || 'root';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
let issues = 0;
try {
  let storageState;
  if (!values['no-sign-in']) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${base}/sign-in`);
    await page.getByRole('button', { name: 'Sign in with GitHub' }).first().click();
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 30_000 });
    storageState = await context.storageState();
    await context.close();
  }

  const visit = async (path, viewport, colorScheme, shot) => {
    const context = await browser.newContext({ viewport, colorScheme, storageState });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    const res = await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const label = `${path} ${viewport.width}×${viewport.height} ${colorScheme}`;
    if (shot) {
      const file = resolve(out, `${slug(path)}-${viewport.width}x${viewport.height}-${colorScheme}.png`);
      await page.screenshot({ path: file, fullPage: true });
      console.log(`${label}  HTTP ${res?.status() ?? '?'}  ${file}`);
    }
    if (overflow > 0) {
      issues++;
      console.log(`  ! ${label}: scrollWidth exceeds innerWidth by ${overflow}px`);
    }
    for (const e of errors) {
      issues++;
      console.log(`  ! ${label}: console error: ${e}`);
    }
    await context.close();
  };

  for (const path of pages) {
    for (const viewport of viewports) {
      for (const scheme of schemes) await visit(path, viewport, scheme, true);
    }
    await visit(path, OVERFLOW_CHECK, schemes[0], false);
  }
} finally {
  await browser.close();
}
console.log(issues === 0 ? 'No console errors, no overflow.' : `${issues} issue(s) found.`);
process.exit(issues === 0 ? 0 : 1);
