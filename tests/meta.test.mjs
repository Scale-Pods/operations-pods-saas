import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptToken, decryptToken, requireAuthenticatedOrgMember } from '../server/metaApi.mjs';

test('metaApi: encryptToken and decryptToken round-trip AES-256-GCM', () => {
  const secret = 'test-encryption-secret-key-32-chars';
  const plaintext = 'EAAGm0PX4ZCpsBA...page_access_token';
  const encrypted = encryptToken(plaintext, secret);
  assert.notEqual(encrypted, plaintext);
  assert.equal(encrypted.split(':').length, 3);
  const decrypted = decryptToken(encrypted, secret);
  assert.equal(decrypted, plaintext);
});

test('metaApi: decryptToken fails with wrong key', () => {
  const encrypted = encryptToken('secret-token', 'key-one');
  assert.throws(() => decryptToken(encrypted, 'key-two'));
});

test('metaApi: encryptToken throws when encryption key is empty', () => {
  assert.throws(() => encryptToken('secret-token', ''), /META_TOKEN_ENCRYPTION_KEY/);
});

test('metaApi: requireAuthenticatedOrgMember rejects missing auth header with 401', async () => {
  await assert.rejects(
    () => requireAuthenticatedOrgMember({ headers: {} }, {}, '11111111-1111-1111-1111-111111111111'),
    (err) => err.statusCode === 401
  );
});

test('metaApi: requireAuthenticatedOrgMember rejects non-member with 403', async () => {
  const mockSupabase = {
    auth: {
      getUser: async () => ({ data: { user: { id: '22222222-2222-2222-2222-222222222222' } }, error: null }),
    },
    from: (table) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
          maybeSingle: async () => ({
            data: table === 'cc_organisations' ? { id: '11111111-1111-1111-1111-111111111111' } : null,
            error: null,
          }),
        }),
      }),
    }),
  };

  await assert.rejects(
    () =>
      requireAuthenticatedOrgMember(
        { headers: { authorization: 'Bearer valid-jwt' } },
        mockSupabase,
        '11111111-1111-1111-1111-111111111111'
      ),
    (err) => err.statusCode === 403
  );
});

test('metaApi: requireAuthenticatedOrgMember allows active cc_organisation_members', async () => {
  const mockSupabase = {
    auth: {
      getUser: async () => ({ data: { user: { id: '22222222-2222-2222-2222-222222222222' } }, error: null }),
    },
    from: (table) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'member-1', user_id: '22222222-2222-2222-2222-222222222222', is_active: true },
                error: null,
              }),
            }),
          }),
          maybeSingle: async () => ({
            data: table === 'cc_organisations' ? { id: '11111111-1111-1111-1111-111111111111' } : null,
            error: null,
          }),
        }),
      }),
    }),
  };

  const res = await requireAuthenticatedOrgMember(
    { headers: { authorization: 'Bearer valid-jwt' } },
    mockSupabase,
    '11111111-1111-1111-1111-111111111111'
  );
  assert.equal(res.user.id, '22222222-2222-2222-2222-222222222222');
  assert.equal(res.member.id, 'member-1');
});
