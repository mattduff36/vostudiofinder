export function adminCredential(name: 'VSF_TEST_ADMIN_EMAIL' | 'VSF_TEST_ADMIN_PASSWORD') {
  const value = process.env[name];
  if (!value) throw new Error('Set ' + name + ' for an isolated test account');
  return value;
}
