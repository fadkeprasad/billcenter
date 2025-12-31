import { Pool } from "pg";

const userId = process.env.SEED_USER_ID;
if (!userId) {
  throw new Error("Missing SEED_USER_ID");
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function seed() {
  await pool.query(
    "insert into gmail_accounts (user_id, email_address, status) values ($1, $2, 'connected') on conflict do nothing",
    [userId, "demo@example.com"]
  );

  await pool.query(
    "insert into gmail_sync_state (user_id, last_scanned_at, initial_sync_completed) values ($1, now(), true) on conflict do nothing",
    [userId]
  );

  const messages = [
    {
      message_id: "seed-msg-1",
      thread_id: "seed-thread-1",
      from_email: "billing@oceanenergy.com",
      subject: "Your Ocean Energy bill is ready",
      snippet_redacted: "Amount Due: $128.44 Due Date: 04/11/2025"
    },
    {
      message_id: "seed-msg-2",
      thread_id: "seed-thread-2",
      from_email: "billing@metrowater.com",
      subject: "Metro Water statement",
      snippet_redacted: "Total due $54.10 due on April 17, 2025"
    }
  ];

  for (const msg of messages) {
    await pool.query(
      `insert into gmail_messages_index (user_id, message_id, thread_id, from_email, subject, snippet_redacted)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (user_id, message_id) do nothing`,
      [userId, msg.message_id, msg.thread_id, msg.from_email, msg.subject, msg.snippet_redacted]
    );
  }

  await pool.query(
    `insert into bills (user_id, merchant_norm, merchant_display, amount_cents, due_date, status, confidence, source_message_id)
     values
       ($1, 'ocean energy', 'Ocean Energy', 12844, '2025-04-11', 'unpaid', 0.9, 'seed-msg-1'),
       ($1, 'metro water', 'Metro Water', 5410, '2025-04-17', 'unpaid', 0.85, 'seed-msg-2')
     on conflict (user_id, source_message_id) do nothing`,
    [userId]
  );

  console.log("Seeded sample data");
  await pool.end();
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
