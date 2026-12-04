const OAUTH_RESOURCE_UPSTREAM =
  'https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/survey-mcp/.well-known/oauth-protected-resource';

export async function onRequest(context) {
  const { request } = context;
  const headers = new Headers(request.headers);
  headers.delete('host');
  const target = new URL(OAUTH_RESOURCE_UPSTREAM);
  target.searchParams.set('via', new URL(request.url).hostname === 'survey.kalvoe.com' ? 'suite' : 'site');
  return fetch(target.toString(), {
    method: request.method,
    headers,
  });
}
