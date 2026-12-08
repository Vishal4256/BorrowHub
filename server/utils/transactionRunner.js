import mongoose from 'mongoose';

const MAX_ATTEMPTS = 3;
const MAX_COMMIT_ATTEMPTS = 3;
const MAX_COMMIT_TIME_MS = 5000;

function isTransactionUnsupported(err) {
  return err.code === 20 || err.code === 303 ||
    /Transaction numbers are only allowed/i.test(err.message || '');
}

function hasErrorLabel(err, label) {
  return typeof err?.hasErrorLabel === 'function' && err.hasErrorLabel(label);
}

function transactionUnavailableError(cause) {
  const error = new Error('This operation requires MongoDB transactions. Configure a replica-set or sharded MongoDB deployment.');
  error.statusCode = 503;
  error.code = 'TRANSACTIONS_UNAVAILABLE';
  error.cause = cause;
  return error;
}

export function createTransactionRunner() {
  return async function runWithTransaction(work) {
    const session = await mongoose.startSession();
    try {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        session.startTransaction({
          readPreference: 'primary',
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          maxCommitTimeMS: MAX_COMMIT_TIME_MS
        });

        try {
          const result = await work(session);
          let committed = false;

          for (let commitAttempt = 1; commitAttempt <= MAX_COMMIT_ATTEMPTS; commitAttempt += 1) {
            try {
              await session.commitTransaction();
              committed = true;
              break;
            } catch (err) {
              if (isTransactionUnsupported(err)) {
                throw transactionUnavailableError(err);
              }
              if (hasErrorLabel(err, 'UnknownTransactionCommitResult')) {
                if (commitAttempt < MAX_COMMIT_ATTEMPTS) continue;
                const unknownResultError = transactionUnavailableError(err);
                unknownResultError.code = 'TRANSACTION_COMMIT_UNKNOWN';
                throw unknownResultError;
              }
              throw err;
            }
          }

          if (!committed) {
            throw transactionUnavailableError(new Error('Transaction commit attempts were exhausted.'));
          }
          return result;
        } catch (err) {
          if (err.code === 'TRANSACTION_COMMIT_UNKNOWN' || err.code === 'TRANSACTIONS_UNAVAILABLE') throw err;
          if (isTransactionUnsupported(err)) throw transactionUnavailableError(err);
          if (session.inTransaction()) await session.abortTransaction();
          if (hasErrorLabel(err, 'TransientTransactionError') && attempt < MAX_ATTEMPTS) continue;
          throw err;
        }
      }

      throw transactionUnavailableError(new Error('Transaction retry attempts were exhausted.'));
    } finally {
      await session.endSession();
    }
  };
}
