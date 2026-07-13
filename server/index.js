import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-terminal';
import { createDb } from './db.js';
import { createApp } from './app.js';
import { createLogger } from './logger.js';
import { seedDemo } from './demo-seed.js';

const demo = process.argv.includes('--demo');
const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, '..', 'data');

const db = createDb(path.join(dataDir, demo ? 'demo.db' : 'yst.db'));
if (demo) seedDemo(db);

const logger = createLogger(path.join(dataDir, 'logs'));
const app = createApp(db, {
  logger, serveClient: true, sessionClear: true,
  uploadsDir: path.join(dataDir, 'uploads'),
});
const port = process.env.PORT || 3000;

function lanIp() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

app.listen(port, '0.0.0.0', () => {
  const url = `http://${lanIp()}:${port}/`;
  console.log(`\nYST Detailing is running${demo ? ' (DEMO MODE - data/demo.db)' : ''}`);
  console.log(`  Kiosk:  ${url}`);
  console.log(`  Admin:  ${url}admin`);
  console.log('\nScan to open the kiosk on a tablet or phone (same Wi-Fi):\n');
  qrcode.generate(url, { small: true });
});
