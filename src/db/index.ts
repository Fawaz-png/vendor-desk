import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import ws from 'ws';
import * as schema from './schema';
import { getServerEnv } from "@/shared/lib/env";

// Node.js (local dev / scripts) needs ws; Vercel Edge/Serverless has native WebSocket
if (typeof WebSocket === 'undefined') {
    neonConfig.webSocketConstructor = ws;
}

const { DATABASE_URL } = getServerEnv();
const pool = new Pool({ connectionString: DATABASE_URL });

export const db = drizzle(pool, { schema });