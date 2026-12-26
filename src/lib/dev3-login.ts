import { createHmac, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from './db';
import { checkSandbox } from './dev3';

// A per-preview keyed verifier avoids putting production passwords or reusable
// bcrypt hashes in the writable users table. Bind to the original immutable ID.
export async function verifyReviewLogin(user: { id: string; email: string; status: string; role: string; email_verified: unknown }, password: string) {
  checkSandbox();
  if (user.role !== 'ADMIN' || user.status !== 'ACTIVE' || !user.email_verified) return false;
  const [record] = await db.$queryRaw<{salt:string; tag:string}[]>`
    SELECT salt, tag FROM dev3_logins WHERE uid = ${user.id} AND email = ${user.email.toLowerCase()}`;
  if (!record) return false;
  const hash = await bcrypt.hash(password, record.salt);
  const tag = createHmac('sha256', process.env.VSF_LOGIN_KEY!).update(JSON.stringify([user.id, user.email.toLowerCase(), hash])).digest();
  const expected = Buffer.from(record.tag, 'hex');
  return expected.length === tag.length && timingSafeEqual(tag, expected);
}
