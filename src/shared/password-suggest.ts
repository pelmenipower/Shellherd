// Suggested server passwords: rendered in the renderer only, the server never generates one.
export const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export const SERVER_PASSWORD_MIN = 20;

/** Rejection sampling keeps every character equally likely. */
export function generatePassword(random: (n: number) => Uint8Array, length = 24): string {
  const limit = 256 - (256 % PASSWORD_ALPHABET.length);
  let out = '';
  while (out.length < length) {
    for (const byte of random(32)) {
      if (byte < limit && out.length < length) out += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length];
    }
  }
  return out;
}
