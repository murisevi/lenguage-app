import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

export function createPostgresDb(databaseUrl: string) {
  const client = postgres(databaseUrl, { max: 5 });
  return drizzle(client, { schema });
}

export type PostgresDb = ReturnType<typeof createPostgresDb>;
export { and, asc, desc, eq, gt, isNull, max, sql } from 'drizzle-orm';
export * from './schema.ts';
