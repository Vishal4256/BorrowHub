import dotenv from 'dotenv';
import os from 'os';
import path from 'path';
import mongoose from 'mongoose';
import { reindexAllEquipmentEmbeddings } from '../services/ai/embeddingService.js';

dotenv.config();

function parseCliArgs(argv) {
  const args = {
    batchSize: 20,
    maxRetries: 3,
    retryBaseDelayMs: 500,
    resume: false,
    resumeAfterId: null,
    force: false,
    checkpointFile: path.join(os.tmpdir(), 'borrowhub-rag-reindex-checkpoint.json')
  };

  for (const raw of argv) {
    if (raw === '--resume') {
      args.resume = true;
    } else if (raw === '--force') {
      args.force = true;
    } else if (raw.startsWith('--batch-size=')) {
      const val = Number.parseInt(raw.slice('--batch-size='.length), 10);
      if (Number.isFinite(val) && val > 0) args.batchSize = val;
    } else if (raw.startsWith('--max-retries=')) {
      const val = Number.parseInt(raw.slice('--max-retries='.length), 10);
      if (Number.isFinite(val) && val >= 0) args.maxRetries = val;
    } else if (raw.startsWith('--retry-delay-ms=')) {
      const val = Number.parseInt(raw.slice('--retry-delay-ms='.length), 10);
      if (Number.isFinite(val) && val >= 0) args.retryBaseDelayMs = val;
    } else if (raw.startsWith('--resume-after=')) {
      args.resumeAfterId = raw.slice('--resume-after='.length).trim() || null;
      args.resume = true;
    } else if (raw.startsWith('--checkpoint-file=')) {
      const customPath = raw.slice('--checkpoint-file='.length).trim();
      if (customPath) args.checkpointFile = path.resolve(customPath);
    }
  }

  return args;
}

async function run() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGO_URI is required to reindex equipment embeddings.');
  }

  const cli = parseCliArgs(process.argv.slice(2));
  let shuttingDown = false;

  const handleSignal = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.warn(`\n[Reindex] Received ${signal}. Preserving latest batch checkpoint at ${cli.checkpointFile}...`);
    await mongoose.disconnect().catch(() => {});
    process.exit(130);
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));

  await mongoose.connect(mongoUri);
  console.log(
    `[Reindex] Connected to MongoDB. Starting batched RAG reindex (batchSize=${cli.batchSize}, maxRetries=${cli.maxRetries}, resume=${cli.resume}, force=${cli.force})...`
  );

  const summary = await reindexAllEquipmentEmbeddings({
    batchSize: cli.batchSize,
    maxRetries: cli.maxRetries,
    retryBaseDelayMs: cli.retryBaseDelayMs,
    resume: cli.resume,
    resumeAfterId: cli.resumeAfterId,
    force: cli.force,
    checkpointFile: cli.checkpointFile,
    onBatchProgress: (progress) => {
      console.log(
        `[Reindex] Batch #${progress.batchNumber}: ${progress.processed}/${progress.total} processed | synced=${progress.synced} skipped=${progress.skipped} failed=${progress.failed} retried=${progress.retried} | elapsed=${progress.elapsedSeconds}s | cursor=${progress.lastProcessedId}`
      );
    }
  });

  console.log('[Reindex] Final Summary:', JSON.stringify(summary, null, 2));
  await mongoose.disconnect();

  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

run().catch(async (err) => {
  console.error('[Reindex] Fatal error:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
