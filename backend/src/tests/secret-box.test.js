import { createSecretBox } from '../utils/secret-box.js';

const key = (fill) => Buffer.alloc(32, fill);
const box = createSecretBox({ keys: new Map([[1, key(1)]]), activeVersion: 1 });
const secret = { token: 'top-secret-token' };

test('round-trips, and never produces the same ciphertext twice', () => {
  const [a, b] = [box.encrypt(secret, 'ctx'), box.encrypt(secret, 'ctx')];
  expect(box.decrypt(a, 'ctx')).toEqual(secret);
  expect(a.ciphertext).not.toBe(b.ciphertext);
  expect(Buffer.from(a.ciphertext, 'base64').toString('latin1')).not.toContain('top-secret');
});

test('detects any changed byte', () => {
  const { ciphertext, keyVersion } = box.encrypt(secret, 'ctx');
  const data = Buffer.from(ciphertext, 'base64');
  for (const index of [0, 12, 28, data.length - 1]) {
    const changed = Buffer.from(data);
    changed[index] ^= 1;
    const tampered = { ciphertext: changed.toString('base64'), keyVersion };
    expect(() => box.decrypt(tampered, 'ctx')).toThrow();
  }
});

test('ciphertext moved to another row does not decrypt', () => {
  expect(() => box.decrypt(box.encrypt(secret, 'credential:a'), 'credential:b')).toThrow();
});

test('a new active key keeps old values readable until the old key is removed', () => {
  const old = box.encrypt(secret, 'ctx');
  const both = createSecretBox({ keys: new Map([[2, key(2)], [1, key(1)]]), activeVersion: 2 });
  expect(both.decrypt(old, 'ctx')).toEqual(secret);
  expect(both.encrypt(secret, 'ctx').keyVersion).toBe(2);
  const onlyNew = createSecretBox({ keys: new Map([[2, key(2)]]), activeVersion: 2 });
  expect(() => onlyNew.decrypt(old, 'ctx')).toThrow(/version 1 is not configured/);
});
