export type AccountDeletionStages = {
  cancelBilling: () => Promise<void>;
  // Lets the other suite apps get their data ready (Walkthru hands shared
  // organizations on). Runs before anything of the person's is removed.
  prepareSuite?: () => Promise<void>;
  deleteDatabaseRows: () => Promise<void>;
  removeStorage: () => Promise<void>;
  deleteAuthUser: () => Promise<void>;
};

// Every operation in this sequence is deliberately idempotent. Database rows
// are removed transactionally before storage so a failed storage cleanup can
// leave only orphaned blobs, never live document rows pointing at missing PDFs.
export async function runAccountDeletionStages(stages: AccountDeletionStages) {
  await stages.cancelBilling();
  await stages.prepareSuite?.();
  await stages.deleteDatabaseRows();
  await stages.removeStorage();
  await stages.deleteAuthUser();
}

export type OwnedCompany = {
  id: string;
  billingStatus: string | null;
  otherOwners: number;
  otherPeople: number;
};

export const COMPANY_OWNER_MESSAGE = "You're the only owner of a company. Make someone else an owner, or cancel its plan and delete it, then delete your account. Nothing was deleted.";

const BILLED = new Set(['active', 'trialing', 'past_due']);

// The rules leave_organization and delete_organization already keep. Without
// them here, the last owner's account went and the company stayed: billed, with
// nobody left who could cancel it or let anyone in.
export function planOwnedCompanies(owned: OwnedCompany[]) {
  const alone = owned.filter((company) => company.otherOwners === 0);
  return {
    refuse: alone.some((company) => company.otherPeople > 0 || BILLED.has(company.billingStatus ?? '')),
    remove: alone.filter((company) => company.otherPeople === 0 && !BILLED.has(company.billingStatus ?? ''))
      .map((company) => company.id),
  };
}

export function isMissingStripeCustomer(error: unknown) {
  const value = error as { code?: string; statusCode?: number; type?: string } | null;
  return value?.code === 'resource_missing'
    || (value?.statusCode === 404 && value?.type === 'StripeInvalidRequestError');
}

export async function deleteStripeCustomer(stripe: any, customerId?: string | null) {
  if (!customerId) return;
  try {
    await stripe.customers.del(customerId);
  } catch (error) {
    // A previous attempt may have cancelled billing and then failed later.
    // Stripe's missing-customer response therefore means this stage is done.
    if (!isMissingStripeCustomer(error)) throw error;
  }
}
