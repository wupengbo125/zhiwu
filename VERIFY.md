# Verify Zhiwu (知物)

Proven end-to-end verification workflow for `/home/spark/zhiwu` (React 18 + TypeScript + Vite + Tailwind PWA web app).

## Project Facts

- **Repo**: `/home/spark/zhiwu`
- **Tests**: Vitest (`npm test`)
- **Build**: `npm run build` (`tsc && vite build` -> `dist/`)
- **Preview Port**: `127.0.0.1:4179` (isolated ephemeral preview server)

## 1. Doctor

Run unit tests, typecheck, and production build:

```bash
cd /home/spark/zhiwu && npm test && npm run build
```

## 2. Launch, Drive, and Cleanup

Start an isolated `vite preview` server, verify root HTML, `sw.js`, `manifest.webmanifest`, and every referenced bundle/icon asset returns HTTP `200`, then cleanly terminate the server via `trap`:

```bash
cd /home/spark/zhiwu
set -e
npx vite preview --host 127.0.0.1 --port 4179 --strictPort </dev/null >/tmp/zhiwu-preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill $PREVIEW_PID 2>/dev/null || true; rm -f /tmp/zhiwu-preview.log' EXIT

for i in $(seq 1 20); do
  curl -fsS http://127.0.0.1:4179/ >/dev/null 2>&1 && break
  sleep 0.25
done

curl -fsS http://127.0.0.1:4179/ | grep -q '<div id="root">'
curl -fsS http://127.0.0.1:4179/sw.js | grep -q "CACHE"

node --input-type=module - << 'EOF'
import fs from 'node:fs';
const base = 'http://127.0.0.1:4179';
const html = fs.readFileSync('dist/index.html', 'utf8');
const htmlRefs = [...html.matchAll(/(?:src|href)="(\/[^"?#]+)/g)].map(m => m[1]);
const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
if (!manifest.name || !Array.isArray(manifest.icons) || manifest.icons.length === 0) {
  throw new Error('Invalid manifest.webmanifest');
}
const iconRefs = manifest.icons.map(i => i.src.split('?')[0]);
const allRefs = [...new Set([...htmlRefs, ...iconRefs, '/sw.js', '/favicon.ico'])];
for (const ref of allRefs) {
  const res = await fetch(`${base}${ref}`);
  if (res.status !== 200) throw new Error(`Asset ${ref} returned ${res.status}`);
}
console.log(`Preview smoke OK: ${manifest.name}, ${allRefs.length} assets returned HTTP 200`);
EOF

kill $PREVIEW_PID 2>/dev/null || true
wait $PREVIEW_PID 2>/dev/null || true
```

## 3. Evidence Required

- Vitest suite pass count (`0` failures)
- `tsc && vite build` clean exit (`0` errors)
- `Preview smoke OK` confirming `manifest.webmanifest`, `sw.js`, and all referenced HTML/icon assets return HTTP `200`
- Clean `git status` with no stray temporary files or lingering preview processes
