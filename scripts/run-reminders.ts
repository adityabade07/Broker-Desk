import "./env";
// Run daily (cron): npm run reminders
import { pool } from "../src/db/pool";
import { runDailyReminders } from "../src/db/reminders";
runDailyReminders(pool).then(r => { console.log(`Reminders created: ${r.created}`); return pool.end(); }).catch(e => { console.error(e); process.exit(1); });
