import { createHash } from 'node:crypto';

export function stableBucket(
  identityKey: string,
  salt: string,
  channel: string,
): number {
  const digest = createHash('sha256')
    .update(`${salt}:${channel}:${identityKey}`)
    .digest();
  return digest.readUIntBE(0, 6) % 10_000;
}
