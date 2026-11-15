/** Usage: npm run make-admin -- someone@example.com   (user must have signed in at least once) */
import { connectMongo, disconnectMongo } from '../config/db.js';
import { AuditLog, User } from '../models/index.js';

async function main() {
  const email = process.argv[2]?.toLowerCase();
  if (!email) throw new Error('Usage: npm run make-admin -- <email>');
  await connectMongo();
  const user = await User.findOneAndUpdate({ email, status: 'active' }, { $set: { role: 'admin' } }, { returnDocument: 'after' });
  if (!user) throw new Error(`No active user with email ${email}. Sign in once first.`);
  await AuditLog.create({ actorId: user._id, action: 'user.promote_admin_cli', targetType: 'user', targetId: user._id });
  console.log(`${email} is now an admin. Existing sessions pick up the role on next token refresh.`);
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(disconnectMongo);
