import fs from 'node:fs';
import path from 'node:path';

export function createLogger(logDir) {
  fs.mkdirSync(logDir, { recursive: true });
  return {
    error(message, err) {
      const stamp = new Date().toISOString();
      const line = `${stamp} ERROR ${message}${err ? ' ' + (err.stack || err) : ''}\n`;
      fs.appendFileSync(path.join(logDir, `server-${stamp.slice(0, 10)}.log`), line);
    },
  };
}
