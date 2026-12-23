import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const qrCode = require('qrcode-terminal');
const appRoot = path.dirname(fileURLToPath(import.meta.url));
const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 4173);
const keyPath = process.env.CAMERA_APP_TLS_KEY;
const certPath = process.env.CAMERA_APP_TLS_CERT;
const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.wasm', 'application/wasm']
]);

function isPrivateIPv4(address) {
  const [first, second] = address.split('.').map(Number);
  return first === 10
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168);
}

function getNetworkAddresses() {
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1') return [];
  if (host !== '0.0.0.0' && host !== '::') return [host];

  const candidates = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal || !isPrivateIPv4(entry.address)) continue;
      if (/virtual|vEthernet|wsl|hyper-v|vmware|virtualbox|docker|bluetooth|loopback|tap|tunnel/i.test(name)) continue;
      const priority = /wi-?fi|wireless/i.test(name)
        ? 0
        : /ethernet/i.test(name)
          ? 1
          : 2;
      candidates.push({ address: entry.address, priority });
    }
  }
  return candidates
    .sort((left, right) => left.priority - right.priority)
    .map((candidate) => candidate.address)
    .filter((address, index, addresses) => addresses.indexOf(address) === index);
}

if (Boolean(keyPath) !== Boolean(certPath)) {
  throw new Error('Set both CAMERA_APP_TLS_KEY and CAMERA_APP_TLS_CERT to enable HTTPS.');
}

function sendFile(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end();
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch (_error) {
    response.writeHead(400);
    response.end('Invalid request path');
    return;
  }

  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(appRoot, relativePath);
  if (filePath !== appRoot && !filePath.startsWith(`${appRoot}${path.sep}`)) {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    const resolvedPath = !statError && stats.isDirectory()
      ? path.join(filePath, 'index.html')
      : filePath;
    fs.readFile(resolvedPath, (readError, content) => {
      if (readError) {
        response.writeHead(readError.code === 'ENOENT' ? 404 : 500);
        response.end(readError.code === 'ENOENT' ? 'Not found' : 'Could not read requested file');
        return;
      }
      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Length': content.length,
        'Content-Type': contentTypes.get(path.extname(resolvedPath)) || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff'
      });
      response.end(request.method === 'HEAD' ? undefined : content);
    });
  });
}

const server = keyPath
  ? https.createServer({
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath)
  }, sendFile)
  : http.createServer(sendFile);

server.listen(port, host, () => {
  const actualPort = server.address().port;
  const protocol = keyPath ? 'https' : 'http';
  console.log(`Local link:   ${protocol}://localhost:${actualPort}`);

  const networkAddresses = getNetworkAddresses();
  for (const address of networkAddresses) {
    console.log(`Phone link:   ${protocol}://${address}:${actualPort}`);
  }

  if (networkAddresses.length > 0) {
    const qrUrl = `${protocol}://${networkAddresses[0]}:${actualPort}`;
    console.log(`\nScan this QR code to open the app on your phone (${qrUrl}):`);
    qrCode.generate(qrUrl, { small: true });
  } else {
    console.log('No LAN address found. Connect this computer and phone to the same network to get a phone link and QR code.');
  }

  if (!keyPath) {
    console.log('Note: the phone link uses HTTP, so camera access will be blocked until you configure trusted HTTPS.');
  }
  console.log('This development server is intended for a trusted local network only.');
});
