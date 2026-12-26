import { profileUsername } from '@/lib/studios/profile-path';

test('handles accented public studio links and rejects invalid paths', () => {
  expect(profileUsername('Pe%C3%B1a')).toBe('Pe\u00f1a');
  expect(profileUsername('Pe\u00f1a')).toBe('Pe\u00f1a');
  expect(profileUsername('abc%2Fxyz')).toBe('');
  expect(profileUsername('bad%')).toBe('');
  expect(profileUsername('AnyStudio')).toBe('AnyStudio');
});
