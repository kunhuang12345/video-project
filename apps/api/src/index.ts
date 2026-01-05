import { buildServer } from "./server.js";
import { bootstrapAuthIfEnabled } from "./auth.js";
import { getConfig } from "./config.js";
import { createDb, migrate } from "./db.js";
import { seedDemoIfEnabled } from "./demo.js";
import { createS3Clients } from "./s3.js";

const config = getConfig();
const db = createDb(config.databaseUrl);
const s3 = createS3Clients(config);

try {
  await migrate(db.pool);
  await bootstrapAuthIfEnabled(db.pool, config);
  await seedDemoIfEnabled(db.pool, s3, config);

  const app = buildServer({ pool: db.pool, s3, config });
  await app.listen({ port: config.port, host: "0.0.0.0" });
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  if (process.exitCode) {
    await db.close();
  }
}
