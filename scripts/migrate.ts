import "./env";
import { pool } from "../src/db/pool";
import { migrate } from "../src/db/migrate";
migrate(pool).then(a => { console.log(a.length ? `Applied: ${a.join(", ")}` : "Database is up to date."); return pool.end(); }).catch(e => { console.error(e); process.exit(1); });
