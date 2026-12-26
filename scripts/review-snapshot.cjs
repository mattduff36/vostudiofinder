// Read-only operational summary. Never log customer fields or provider payloads.
const { Client } = require('pg');
async function main() {
  const url = new URL(process.env.DATABASE_URL);
  if (!/^\/vsf_dev(?:[12]_261225|3_261226)$/.test(url.pathname) || url.username !== 'review_' + url.pathname.slice(1)) {
    throw new Error('Expected an isolated review database');
  }
  url.searchParams.set('sslmode', 'verify-full');
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '10s'");
    const result = await client.query(`
      SELECT count(*) AS active_visible,
        count(DISTINCT lower(trim(city))) AS cities,
        count(*) FILTER (WHERE city='' OR latitude IS NULL OR longitude IS NULL) AS incomplete_locations,
        (SELECT count(*) FROM stripe_webhook_events WHERE NOT processed) AS unfinished_stripe,
        (SELECT count(*) FROM stripe_webhook_events WHERE NOT processed AND created_at > now()-interval '30 days') AS recent_unfinished,
        (SELECT count(*) FROM email_deliveries WHERE lease_expires_at < now() AND sent_at IS NULL) AS overdue_email_leases,
        (SELECT count(*) FROM refund_operations WHERE lease_expires_at < now()) AS overdue_refund_leases,
        (SELECT count(*) FROM users WHERE created_at >= now()-interval '30 days') AS recent_signups,
        (SELECT count(*) FROM users WHERE created_at >= now()-interval '30 days' AND email_verified) AS recent_verified
      FROM studio_profiles WHERE status='ACTIVE' AND is_profile_visible`);
    console.table(result.rows);
  } finally {
    await client.end();
  }
}
main().catch(error => { console.error('Snapshot review failed', error.code || error.name); process.exitCode = 1; });
