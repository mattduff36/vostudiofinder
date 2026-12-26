// Coalesce concurrent navigation reads, without caching across users or page updates.
const pending = new Map<string, Promise<Response>>();

export async function navigationRead(path: '/api/user/profile' | '/api/platform-updates/has-new', userId: string) {
  const key = userId + ':' + path;
  let request = pending.get(key);
  if (!request) {
    request = fetch(path).finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return (await request).clone();
}
