/**
 * Runs the repository contract against a real MongoDB.
 * Requires MONGO_URL (CI starts a mongo service container); skipped otherwise.
 */
import { test } from 'node:test';
import { MongoClient } from 'mongodb';
import { MongoRepo } from '../src/core/repo/mongo.js';
import { runRepoContract } from './repo-contract.js';

const url = process.env.MONGO_URL;

if (!url) {
  test('MongoRepo contract (skipped: set MONGO_URL to run against MongoDB)', { skip: true }, () => {});
} else {
  const client = new MongoClient(url);
  let n = 0;
  runRepoContract(
    'MongoRepo',
    async () => {
      await client.connect();
      const db = client.db(`contentry_test_${process.pid}_${n++}`);
      await db.dropDatabase();
      return new MongoRepo(db).init();
    },
    {
      after: async () => {
        const admin = client.db().admin();
        const { databases } = await admin.listDatabases();
        for (const d of databases) if (d.name.startsWith(`contentry_test_${process.pid}_`)) await client.db(d.name).dropDatabase();
        await client.close();
      },
    },
  );
}
