// OneDrive uses a connected_services row and, on desktop, a local MSAL
// cache. Do not tell Settings to unlink the sign-in identity until both
// have been cleared. A desktop user may have no marker row to begin with.
export async function disconnectMicrosoft(client, userId, clearCache) {
  if (!client || !userId) throw new Error('Could not reach your account. Try again.');
  const service = () => client.from('connected_services');
  const forAccount = query => query.eq('user_id', userId).eq('service_name', 'microsoft');
  const { data, error } = await forAccount(service().delete()).select('id');
  if (error) throw error;
  if (!data?.length) {
    const check = await forAccount(service().select('id')).maybeSingle();
    if (check.error) throw check.error;
    if (check.data) throw new Error('Could not disconnect OneDrive. Try again.');
  }
  if (clearCache) {
    const result = await clearCache();
    if (!result?.success) throw new Error(result?.error || 'Could not sign out of Microsoft. Try again.');
  }
}
