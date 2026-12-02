/**
 * Re-creates the demo project in MongoDB:  MONGO_URL=mongodb://localhost:27017 npm run seed
 * WARNING: removes all existing Contentry data in the database.
 */
import { MongoClient } from 'mongodb';
import { CmsService } from '../src/core/service.js';
import { MongoRepo } from '../src/core/repo/mongo.js';
import { seedProject, DEMO_EMAIL, DEMO_PASSWORD } from '../src/core/seed.js';
import { createAuth, hashPassword } from '../src/server/auth.js';

const url = process.env.MONGO_URL;
if (!url) {
  console.error('Set MONGO_URL, e.g. mongodb://localhost:27017');
  process.exit(1);
}
const client = await new MongoClient(url).connect();
try {
  const repo = await new MongoRepo(client.db(process.env.MONGO_DB || 'contentry')).init();
  await repo.reset();
  const service = new CmsService({ repo, auth: createAuth(process.env.TOKEN_SECRET || 'seed-script-secret-0000') });
  const stats = await seedProject(service, { passwordHash: hashPassword(DEMO_PASSWORD) });
  console.log(`Seeded ${stats.models} models, ${stats.entries} entries, ${stats.users} users.`);
  console.log(`Sign in: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
} finally {
  await client.close();
}
