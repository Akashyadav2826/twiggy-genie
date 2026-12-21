import { config } from './config.js';
import { getDb } from './db.js';
import { createApp } from './app.js';

const db = getDb();
const app = createApp(db);

if (config.nodeEnv === 'production' && config.usesEphemeralSecret) {
  console.warn(
    '[SECURITY WARNING] JWT_SECRET is not set in production; sessions will reset on restart. Set JWT_SECRET in your host environment.'
  );
}

app.listen(config.port, '0.0.0.0', () => {
  const restCount = Number(db.prepare('SELECT COUNT(*) AS cnt FROM restaurants').get()?.cnt ?? 0);
  const dishCount = Number(db.prepare('SELECT COUNT(*) AS cnt FROM dishes').get()?.cnt ?? 0);
  console.log(
    `[Twiggy Genie + TrustShield] listening on http://0.0.0.0:${config.port} | MCP: /mcp | Policy: ${config.policyVersion} | Catalog: ${restCount} restaurants, ${dishCount} dishes | Agent: ${config.openaiApiKey ? 'OpenAI' : 'Deterministic'} | DemoToggle: ${config.allowAdminDemoToggle}`
  );
});
