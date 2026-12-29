import test from 'node:test';
import assert from 'node:assert';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'printok_test_jwt_secret_key';

import { createDocumentLink, readDocumentToken, DOCUMENT_PATH } from '../documentLinks';

test('document links', async (t) => {
  process.env.API_BASE_URL = 'https://api.example.test/';
  const key = 'temp_docs/job_abc.pdf';
  const now = Date.now();
  const link = createDocumentLink(key, 300, now);
  const token = link.slice(link.lastIndexOf('/') + 1);

  await t.test('grant the one object they name', () => {
    assert.ok(link.startsWith(`https://api.example.test${DOCUMENT_PATH}`));
    assert.strictEqual(readDocumentToken(token, now), key);
  });

  await t.test('expire', () => {
    assert.strictEqual(readDocumentToken(token, now + 299_000), key);
    assert.strictEqual(readDocumentToken(token, now + 300_000), null);
  });

  await t.test('cannot be altered or forged', () => {
    const [, signature] = token.split('.');
    const other = Buffer.from(JSON.stringify({ k: 'temp_docs/job_xyz.pdf', e: now + 1e9 })).toString('base64url');
    for (const bad of [`${other}.${signature}`, `${token}.x`, token.slice(0, -2), other, '', '.']) {
      assert.strictEqual(readDocumentToken(bad, now), null, bad);
    }
  });
});
