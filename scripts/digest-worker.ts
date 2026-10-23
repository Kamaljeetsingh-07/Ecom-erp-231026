import { loadEnvConfig } from '@next/env';
loadEnvConfig(process.cwd());

async function main() {
  const { ensureSchema, getPool } = await import('../lib/mysql');
  const { ensureUserManagementSchema } = await import('../lib/user-management-schema');
  const { runDigestTick, gmailConfigured } = await import('../lib/digest-worker');
  await ensureSchema();
  await ensureUserManagementSchema();
  if (process.argv.includes('--check')) {
    console.log(`Database and activity-email schema ready. Gmail ${gmailConfigured() ? 'configured' : 'not configured'}. No emails sent.`);
    await getPool().end();
    return;
  }
  if (!gmailConfigured()) console.log('Gmail credentials missing. Configure GMAIL_USER and GMAIL_APP_PASSWORD in .env.local. Sending is disabled.');
  let stopped = false;
  process.on('SIGINT', () => { stopped = true; });
  process.on('SIGTERM', () => { stopped = true; });
  do {
    try { await runDigestTick(); } catch { console.error('Digest cycle failed; check MySQL connectivity. Will retry next cycle.'); }
    if (process.argv.includes('--once')) break;
    if (!stopped) await new Promise(resolve => setTimeout(resolve, 60000));
  } while (!stopped);
  await getPool().end();
}
main().catch(async () => {
  console.error('Digest worker could not initialize. Check database configuration.');
  try { const { getPool } = await import('../lib/mysql'); await getPool().end(); } catch {}
  process.exitCode=1;
});
