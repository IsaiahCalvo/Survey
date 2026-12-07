export function createLinkedIdentityActions(auth, redirectTo) {
  async function getLinkedIdentities() {
    const { data, error } = await auth.getUserIdentities();
    if (error) throw error;
    return data?.identities || [];
  }

  async function link(provider) {
    const { data, error } = await auth.linkIdentity({
      provider,
      options: {
        redirectTo: redirectTo(),
        scopes: provider === 'azure' ? 'email' : 'openid email profile',
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) throw error;
    return data;
  }

  return {
    getLinkedIdentities,
    linkGoogleAccount: () => link('google'),
    linkMicrosoftAccount: () => link('azure'),
    async unlinkIdentityAccount(identity) {
      const identities = await getLinkedIdentities();
      const current = identities.find((item) => item.identity_id === identity?.identity_id);
      if (!current) throw new Error('This sign-in method is no longer linked.');
      if (identities.length <= 1) throw new Error('Link another sign-in method before unlinking this one.');
      const { error } = await auth.unlinkIdentity(current);
      if (error) throw error;
      return getLinkedIdentities();
    },
  };
}
