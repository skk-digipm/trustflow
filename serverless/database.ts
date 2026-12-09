import { neon } from '@neondatabase/serverless';
let client: ReturnType<typeof neon> | undefined;
export function database(): any {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL;
  if (!url) throw new Error('Set DATABASE_URL in Vercel after adding a Postgres database.');
  client ??= neon(url);
  return client as any;
}
let schemaReady: Promise<void> | undefined;
export async function ensureSchema() {
  schemaReady ??= (async () => {
    const sql = database();
    await sql`CREATE TABLE IF NOT EXISTS trustflow_demo_users (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, salt text NOT NULL, password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), is_active boolean NOT NULL DEFAULT true)`;
    await sql`CREATE TABLE IF NOT EXISTS trustflow_demo_sessions (token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES trustflow_demo_users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS trustflow_demo_state (user_id text PRIMARY KEY, state jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;
    await sql`CREATE TABLE IF NOT EXISTS trustflow_demo_audit (id text PRIMARY KEY, user_id text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), actor text NOT NULL, event text NOT NULL, payment_type text, amount numeric, transaction_id text, request_id text, trusted_person_id text, trusted_person_name text, trusted_person_role text)`;
    await sql`ALTER TABLE trustflow_demo_audit ADD COLUMN IF NOT EXISTS trusted_person_id text, ADD COLUMN IF NOT EXISTS trusted_person_name text, ADD COLUMN IF NOT EXISTS trusted_person_role text`;
    await sql`CREATE INDEX IF NOT EXISTS trustflow_demo_audit_user_time_idx ON trustflow_demo_audit(user_id, occurred_at DESC)`;
    await sql`CREATE TABLE IF NOT EXISTS trustflow_demo_feedback (id text PRIMARY KEY, user_id text NOT NULL REFERENCES trustflow_demo_users(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5), area text NOT NULL, preview_mode text NOT NULL, message text NOT NULL)`;
    await sql`CREATE INDEX IF NOT EXISTS trustflow_demo_feedback_user_time_idx ON trustflow_demo_feedback(user_id, created_at DESC)`;
  })().catch((error) => { schemaReady = undefined; throw error; });
  return schemaReady;
}
