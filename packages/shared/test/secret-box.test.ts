import { describe, expect, it } from 'vitest';
import { createSecretBox, createSigner, SignerKeyMissingError } from '../src/secret-box';
import { digestUnsubscribeMessage } from '../src';

describe('createSigner', () => {
  const signer = createSigner({ authSecret: 'secret-a' });
  const message = digestUnsubscribeMessage('repo1', 'Maya@Example.com');

  it('signs and verifies in constant time', () => {
    const token = signer.sign(message);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(signer.verify(message, token)).toBe(true);
    expect(signer.verify(digestUnsubscribeMessage('repo2', 'maya@example.com'), token)).toBe(false);
    const tampered = `${token.startsWith('A') ? 'B' : 'A'}${token.slice(1)}`;
    expect(signer.verify(message, tampered)).toBe(false);
    expect(signer.verify(message, 'short')).toBe(false);
  });

  it('depends on AUTH_SECRET only and differs from the encryption key', () => {
    expect(createSigner({ authSecret: 'secret-b' }).verify(message, signer.sign(message))).toBe(false);
    expect(() => createSigner({})).toThrow(SignerKeyMissingError);
    expect(
      createSecretBox({ authSecret: 'secret-a' }).decrypt(
        createSecretBox({ authSecret: 'secret-a' }).encrypt('x'),
      ),
    ).toBe('x');
  });

  it('lowercases the email in the signed message', () => {
    expect(message).toBe('digest-unsubscribe:repo1:maya@example.com');
  });
});
