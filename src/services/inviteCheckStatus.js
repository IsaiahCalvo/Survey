/** An invite check that got no answer is not an invalid invite. */
export function inviteCheckFailedStatus(error) {
  return error?.code === '22P02' ? 'invalid' : 'failed'; // 22P02: the token isn't one
}
