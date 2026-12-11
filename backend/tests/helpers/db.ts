import mongoose, { Model } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let server: MongoMemoryServer | null = null;

/** In-memory Mongo per test file. Call in beforeAll/afterEach/afterAll. */
export async function connectTestDb(indexedModels: Model<any>[] = []): Promise<void> {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri());
    // Only build indexes for models under test (some legacy models have conflicting index defs).
    await Promise.all(indexedModels.map((m) => m.syncIndexes()));
}

export async function clearTestDb(): Promise<void> {
    await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
}

export async function closeTestDb(): Promise<void> {
    await mongoose.disconnect();
    await server?.stop();
    server = null;
}
