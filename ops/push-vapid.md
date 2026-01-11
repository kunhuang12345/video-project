# Web Push (VAPID) keys (Iter-10 F147)

This project stores VAPID keys in env vars:
- `PUSH_VAPID_PUBLIC_KEY`: base64url of the **65-byte uncompressed P-256 public key** (`0x04 || X(32) || Y(32)`).
- `PUSH_VAPID_PRIVATE_KEY`: base64url of the **32-byte P-256 private key** (`d`).
- `PUSH_SUBJECT` (optional): e.g. `mailto:you@example.com` or `https://your-domain.example`.

When keys are not configured, push-related endpoints return `404` (safe-by-default).

## Generate keys (Node.js)

Run:

```bash
node - <<'NODE'
const { generateKeyPairSync } = require('node:crypto');
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

const pub = publicKey.export({ format: 'jwk' });
const priv = privateKey.export({ format: 'jwk' });

const x = Buffer.from(pub.x, 'base64url');
const y = Buffer.from(pub.y, 'base64url');
const uncompressed = Buffer.concat([Buffer.from([0x04]), x, y]);

console.log('PUSH_VAPID_PUBLIC_KEY=' + uncompressed.toString('base64url'));
console.log('PUSH_VAPID_PRIVATE_KEY=' + Buffer.from(priv.d, 'base64url').toString('base64url'));
NODE
```
