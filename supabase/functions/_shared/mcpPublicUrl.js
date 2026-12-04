// The address an outside agent was given for Survey's MCP connector.
//
// The connector answers at its Supabase function address and, through a
// vercel.json rewrite, at https://surveytool.app/mcp. The rewrite adds
// ?via=site. Agents check that the resource named in the sign-in metadata is
// the address they connected to (RFC 9728; the MCP SDK refuses a mismatch), so
// each request is answered with the address it came through. Both keep
// working: people who added the old address are not cut off.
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
