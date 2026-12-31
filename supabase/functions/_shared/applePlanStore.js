// Writes a purchase Apple signed to the database (KAL-1087). Both ways in, the
// app (apple-plan) and Apple's own notices (apple-notices), come through here.
import { applePlanRecord } from './applePlans.js';
import { readAppleSigned } from './appleSigned.js';

/**
 * Checks and records one purchase. `caller` is the signed-in person who sent
 * it, null for Apple's notices. Answers the database's word for it, or
 * 'not_ours' for a product of nobody's. Throws AppleSignatureError when Apple
 * didn't sign it, and any database error so the sender tries again.
 * @param {any} db
 * @param {{transaction: string, renewal?: string | null, caller?: string | null, sandbox?: boolean}} purchase
 * @param {(jws: string) => Promise<any>} [read] the tests' own reader; the functions never pass one
 */
export async function recordApplePurchase(db, { transaction, renewal = null, caller = null, sandbox = true }, read = readAppleSigned) {
  const signedTransaction = await read(transaction);
  const signedRenewal = renewal ? await read(renewal) : null;
  const record = applePlanRecord(signedTransaction, signedRenewal);
  if (!record || (record.environment === 'Sandbox' && !sandbox)) return { outcome: 'not_ours', record: null };
  const { data, error } = await db.rpc('record_apple_plan', {
    p_original_transaction_id: record.originalTransactionId,
    p_user: record.userId,
    p_caller: caller,
    p_plan: record.plan,
    p_product_id: record.productId,
    p_status: record.status,
    p_period_end: record.periodEnd,
    p_cancel_at: record.cancelAt,
    p_purchased_at: record.purchasedAt,
    p_signed_at: record.signedAt,
    p_renewal_signed_at: record.renewalSignedAt,
    p_environment: record.environment,
  });
  if (error) throw new Error(`record_apple_plan: ${error.message}`);
  return { outcome: String(data), record };
}
