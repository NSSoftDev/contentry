import { MemoryRepo } from '../src/core/repo/memory.js';
import { runRepoContract } from './repo-contract.js';

runRepoContract('MemoryRepo', async () => new MemoryRepo());
