// The address an outside agent was given for Survey's MCP connector.
//
// The connector answers at its Supabase function address and, through a
// Vercel rewrites, at both public addresses below. The rewrite adds ?via=site
// or ?via=suite. Agents check that the resource in the sign-in metadata matches
// the address they connected to (RFC 9728).
export const SITE_MCP_URL = 'https://surveytool.app/mcp';
export const SUITE_MCP_URL = 'https://survey.kalvoe.com/mcp';

export function mcpPublicUrl(requestUrl, functionUrl) {
  const url = new URL(requestUrl);
  if (url.origin === 'https://survey.kalvoe.com') return SUITE_MCP_URL;
  if (url.origin === 'https://surveytool.app') return SITE_MCP_URL;
  const via = url.searchParams.get('via');
  if (via === 'suite') return SUITE_MCP_URL;
  return via === 'site' ? SITE_MCP_URL : functionUrl;
}

export function mcpMetadataUrl(publicUrl) {
  const url = new URL(publicUrl);
  return url.pathname === '/mcp'
    ? `${url.origin}/.well-known/oauth-protected-resource/mcp`
    : `${publicUrl}/.well-known/oauth-protected-resource`;
}

export function mcpAuthHeaders(publicUrl, needsWrite = false) {
  const metadata = `Bearer resource_metadata="${mcpMetadataUrl(publicUrl)}"`;
  return { 'WWW-Authenticate': needsWrite ? `${metadata}, error="insufficient_scope", scope="write"` : metadata };
}


/** Call only after Supabase Auth has verified the bearer token. */
export function hasMcpJwtAudience(token, publicUrl) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { aud } = JSON.parse(atob(payload));
    const audiences = Array.isArray(aud) ? aud : [aud];
    return audiences.includes(publicUrl) || audiences.includes('authenticated');
  } catch {
    return false;
  }
}
