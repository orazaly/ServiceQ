import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './db.js';
import { createApp } from './app.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const db = createDb(path.join(root, '..', 'data', 'yst.db'));
const app = createApp(db, { serveClient: true });
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`YST Detailing running at http://localhost:${port}/`));
