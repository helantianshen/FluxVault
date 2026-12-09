const ENC_PREFIX = "enc1:";

async function deriveAesKey(secret: string, usage: "encrypt" | "decrypt") {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, [usage]);
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function fromBase64Url(encoded: string) {
  const padded =
    encoded.replaceAll("-", "+").replaceAll("_", "/") +
    "=".repeat((4 - (encoded.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export async function encryptCredentials(
  secret: string,
  plaintext: string,
): Promise<string> {
  if (!secret) throw new Error("missing encryption secret");
  const key = await deriveAesKey(secret, "encrypt");
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      key,
      new TextEncoder().encode(plaintext),
    ),
  );
  const combined = new Uint8Array(nonce.length + encrypted.length);
  combined.set(nonce, 0);
  combined.set(encrypted, nonce.length);
  return ENC_PREFIX + toBase64Url(combined);
}

export async function decryptCredentials(
  secret: string,
  encoded: string,
): Promise<string> {
  if (!secret || !encoded.startsWith(ENC_PREFIX))
    throw new Error("invalid encrypted credentials");
  const raw = fromBase64Url(encoded.slice(ENC_PREFIX.length));
  if (raw.byteLength < 13) throw new Error("corrupted encrypted credentials");
  const nonce = raw.slice(0, 12);
  const ciphertext = raw.slice(12);
  const key = await deriveAesKey(secret, "decrypt");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce },
    key,
    ciphertext,
  );
  return new TextDecoder().decode(plain);
}
