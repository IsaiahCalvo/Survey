/**
 * The file for a new version of a drawing (KAL-1055). A Project keeps one document for the same bytes, older versions and
 * what is in Archive included. So a plan that goes back to how it was before would come in on the old version nobody
 * sees, or on one somebody deleted, and leave the crew's work behind. It gets a note after its last line, which no
 * reader shows, and is a version of its own.
 * With nothing to replace, one in Archive comes back out as it was.
 * @param {File} file
 * @param {{ supabase:object, userId:string, projectId?:string|null, replaced?:{id:string}|null }} to
 * @returns {Promise<File>}
 */
export async function fileForVersion(file, { supabase, userId, projectId = null, replaced = null }) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  for (let version = 1; ; version += 1) {
    const note = version > 1 ? new TextEncoder().encode(`\n%KalVoe version ${version}\n`) : new Uint8Array();
    const out = new Uint8Array(bytes.length + note.length);
    out.set(bytes);
    out.set(note, bytes.length);
    const sha = [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', out))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const same = supabase.from('documents').select('id, superseded_by, user_archived_at').eq('user_id', userId).eq('content_sha256', sha);
    const { data, error } = await (projectId ? same.eq('project_id', projectId) : same.is('project_id', null)).limit(1);
    if (error) throw error;
    const [row] = data || [];
    // One that is in the lists is used: a send that was cut off left it, or the crew put the same PDF in by hand.
    const free = !row || row.id === replaced?.id || !(row.superseded_by || (replaced && row.user_archived_at));
    if (free) return version > 1 ? new File([out], file.name, { type: 'application/pdf' }) : file;
  }
}
