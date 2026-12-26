import { navigationRead } from '@/lib/navigation-requests';

test('shares simultaneous reads only within a session and retries after completion', async () => {
  const previous = global.fetch;
  const clone = jest.fn(() => ({}));
  global.fetch = jest.fn().mockResolvedValue({ clone });
  try {
    const get = (id: string) => navigationRead('/api/user/profile', id);
    await Promise.all([get('a'), get('a'), get('b')]);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(clone).toHaveBeenCalledTimes(3);
    await get('a');
    expect(global.fetch).toHaveBeenCalledTimes(3);
  } finally {
    global.fetch = previous;
  }
});
