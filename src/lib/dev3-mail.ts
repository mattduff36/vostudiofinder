import { randomUUID } from 'node:crypto';
import { checkSandbox } from './dev3';
import { db } from './db';

export async function captureMail(mail: { to:string; subject:string; html:string }, key = randomUUID() as string) {
  checkSandbox();
  const [item] = await db.$queryRaw<{id:string}[]>`
    INSERT INTO dev3_inbox (id, dedupe, recipient, subject, body)
    VALUES (${randomUUID()}, ${key}, ${mail.to}, ${mail.subject}, ${mail.html})
    ON CONFLICT (dedupe) DO UPDATE SET dedupe = excluded.dedupe RETURNING id`;
  if (!item) throw new Error('Capture failed');
  return item.id;
}
