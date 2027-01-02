// The mail that tells a person their own profile changed (name, password).
// True only when the server took the request, so the screen never claims a
// mail that was not sent.
import { getSupabaseSession } from '../supabaseClient';

export async function sendProfileChangeNote(changedFields) {
  try {
    const session = await getSupabaseSession('AccountSettings.profileNotification');
    if (!session) return false;
    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-profile-change-notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ changedFields }),
    });
    if (!response.ok) console.error('Failed to send notification email');
    return response.ok;
  } catch (error) {
    console.error('Error sending notification email:', error);
    return false;
  }
}
