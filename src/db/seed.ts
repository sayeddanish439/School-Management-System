import * as dotenv from 'dotenv';
dotenv.config();

import { ensureSeeded } from './seed-data.ts';
import { pool } from './index.ts';

async function main() {
  try {
    await ensureSeeded();
    console.log('Seed script finished successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
