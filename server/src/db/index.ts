import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export async function initDb(): Promise<void> {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8').replace(/^\uFEFF/, '');
  await pool.query(sql);
}