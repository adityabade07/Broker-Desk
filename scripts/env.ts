// Import this FIRST in every script: loads .env (Next.js does this for the app, but plain scripts do not).
import "dotenv/config";
if (!process.env.DATABASE_URL) { console.error("DATABASE_URL is not set.\nCopy .env.example to .env, put your database address in it, and run the command again."); process.exit(1); }
