import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const startedAt = performance.now();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

const useColor = Boolean(process.stdout.isTTY);
const c = {
  reset: useColor ? '\x1b[0m' : '',
  bold: useColor ? '\x1b[1m' : '',
  dim: useColor ? '\x1b[2m' : '',
  cyan: useColor ? '\x1b[36m' : '',
  brightCyan: useColor ? '\x1b[96m' : '',
  green: useColor ? '\x1b[92m' : '',
  yellow: useColor ? '\x1b[93m' : '',
  indigo: useColor ? '\x1b[94m' : '',
  white: useColor ? '\x1b[97m' : '',
  red: useColor ? '\x1b[91m' : '',
};

function detectLanAdapter() {
  const virtualKeywords = [
    'virtual',
    'vethernet',
    'wsl',
    'hyper-v',
    'docker',
    'vmware',
    'virtualbox',
    'loopback',
  ];
  const candidates = [];

  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const iface of list ?? []) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      if (iface.address.startsWith('169.254.')) continue;

      const lower = name.toLowerCase();
      const isVirtual = virtualKeywords.some((kw) => lower.includes(kw)) ? 1 : 0;
      const subnetScore = iface.address.startsWith('192.168.')
        ? 0
        : iface.address.startsWith('10.')
          ? 1
          : 2;

      candidates.push({
        ip: iface.address,
        adapter: name,
        score: isVirtual * 10 + subnetScore,
      });
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  return candidates[0] ?? null;
}

function openInBrowser(url) {
  if (process.env.MIZWORK_NO_OPEN === '1') return;

  if (process.platform === 'win32') {
    const child = spawn('cmd', ['/c', 'start', '', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return;
  }

  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(opener, [url], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}

function printDashboard({
  viteVersion,
  adapterName,
  actualPort,
  readyMs,
  localUrl,
  networkUrl,
  targetUrl,
}) {
  if (process.stdout.isTTY) {
    process.stdout.write('\x1Bc');
  }

  const lines = [
    '',
    `  ${c.brightCyan}╔══════════════════════════════════════════════════════════════════╗${c.reset}`,
    `  ${c.brightCyan}║${c.reset}              ${c.bold}${c.white}MIZWORK  ·  WORKFLOW DIAGRAM STUDIO${c.reset}                 ${c.brightCyan}║${c.reset}`,
    `  ${c.brightCyan}║${c.reset}        ${c.dim}Visual Flowcharts · Smart Routing · Kanban Board${c.reset}          ${c.brightCyan}║${c.reset}`,
    `  ${c.brightCyan}╚══════════════════════════════════════════════════════════════════╝${c.reset}`,
    '',
    `  ${c.bold}${c.indigo}[ PROJECT & ENVIRONMENT ]${c.reset}`,
    `    ${c.dim}• Directory       :${c.reset} ${c.white}${projectRoot}${c.reset}`,
    `    ${c.dim}• Runtime         :${c.reset} ${c.white}Node.js ${process.version}${c.reset}  ${c.dim}·${c.reset}  ${c.cyan}Vite v${viteVersion}${c.reset}`,
    `    ${c.dim}• Network Adapter :${c.reset} ${c.white}${adapterName}${c.reset}`,
    `    ${c.dim}• Active Port     :${c.reset} ${c.white}${actualPort}${c.reset}`,
    `    ${c.dim}• Ready Time      :${c.reset} ${c.green}${readyMs} ms${c.reset} ${c.dim}(Zero timer — instant launch)${c.reset}`,
    '',
    `  ${c.bold}${c.indigo}[ ACCESS URLS ]${c.reset}`,
    `    ${c.dim}• Localhost       :${c.reset} ${c.cyan}${localUrl}${c.reset}`,
    `    ${c.dim}• Local Network   :${c.reset} ${networkUrl ? `${c.green}${networkUrl}${c.reset}` : `${c.yellow}Unavailable (using Localhost)${c.reset}`}`,
    `    ${c.dim}• Browser Opened  :${c.reset} ${c.bold}${c.brightCyan}${targetUrl}${c.reset}`,
    '',
    `  ${c.bold}${c.indigo}[ CONTROLS ]${c.reset}`,
    `    ${c.dim}• Re-open Browser :${c.reset} Press ${c.bold}${c.white}[o] + Enter${c.reset}`,
    `    ${c.dim}• Restart Server  :${c.reset} Press ${c.bold}${c.white}[r] + Enter${c.reset}`,
    `    ${c.dim}• Clear Console   :${c.reset} Press ${c.bold}${c.white}[c] + Enter${c.reset}`,
    `    ${c.dim}• Stop Studio     :${c.reset} Press ${c.bold}${c.white}[Ctrl + C]${c.reset}`,
    `  ${c.dim}────────────────────────────────────────────────────────────────────${c.reset}`,
    `  ${c.green}✓ Studio live and running. Waiting for changes...${c.reset}`,
    '',
  ];

  console.log(lines.join('\n'));
}

async function main() {
  const viteDir = path.join(projectRoot, 'node_modules', 'vite');
  if (!fs.existsSync(viteDir)) {
    console.log('');
    console.log('  [Setup] Dependencies not found. Running npm install...');
    console.log('');
    const installRes = spawnSync('npm', ['install'], {
      cwd: projectRoot,
      stdio: 'inherit',
      shell: true,
    });
    if (installRes.status !== 0) {
      throw new Error(`npm install exited with code ${installRes.status ?? 1}`);
    }
  }

  const preferredLan = detectLanAdapter();
  const { createServer, version: viteVersion } = await import('vite');

  const server = await createServer({
    root: projectRoot,
    server: {
      host: true,
      port: 5173,
    },
    clearScreen: false,
  });

  await server.listen();

  const localUrl = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5173/';
  const networkUrls = server.resolvedUrls?.network ?? [];
  const matchedNetworkUrl = preferredLan
    ? networkUrls.find((url) => url.includes(preferredLan.ip))
    : undefined;
  const networkUrl = matchedNetworkUrl ?? networkUrls[0] ?? null;
  const targetUrl = networkUrl ?? localUrl;
  const actualPort = new URL(targetUrl).port || '5173';
  const readyMs = Math.round(performance.now() - startedAt);
  const adapterName = preferredLan?.adapter ?? (networkUrl ? 'Active LAN / Wi-Fi' : 'Local Loopback');

  openInBrowser(targetUrl);

  printDashboard({
    viteVersion,
    adapterName,
    actualPort,
    readyMs,
    localUrl,
    networkUrl,
    targetUrl,
  });

  server.bindCLIShortcuts({
    print: false,
    customShortcuts: [
      {
        key: 'o',
        description: 'open local network URL in browser',
        action: () => openInBrowser(targetUrl),
      },
    ],
  });

  if (process.env.MIZWORK_SMOKE_TEST === '1') {
    const res = await fetch(localUrl);
    if (!res.ok) {
      await server.close();
      throw new Error(`Smoke test HTTP check failed with status ${res.status}`);
    }
    await server.close();
    console.log(`  [SmokeTest] HTTP ${res.status} verified on ${localUrl}`);
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('');
  console.error(`  ${c.red}[ERROR] Failed to start MizWork Studio:${c.reset}`);
  console.error(`  ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  console.error('');
  process.exit(1);
});
