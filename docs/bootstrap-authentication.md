# Local bootstrap authentication and TB-019 verification

PowerShell variables belong to one process. Restarting a terminal does not restore
`$ownerToken` or `$bootstrap`. The 64-character SHA-256 hash in the backend `.env`
cannot recover the original 43-character opaque bearer token.

Use the Windows helper from the repository root:

```powershell
# Inspect whether an encrypted token exists for this checkout.
powershell -NoProfile -File scripts/bootstrap-token.ps1 -Action Status

# Save an existing token through a hidden prompt, after validating its hash.
powershell -NoProfile -File scripts/bootstrap-token.ps1 -Action Import

# Build first, then restore and use the token without displaying it.
npm run build:backend
powershell -NoProfile -File scripts/bootstrap-token.ps1 -Action Verify
```

The helper stores only Windows DPAPI ciphertext under
`%LOCALAPPDATA%\ThreadBridge`, outside the repository. Decryption requires the
same Windows account and computer. A checkout-specific filename separates local
repositories. No raw token is written to disk, printed, or passed in command-line
arguments. Verification decrypts it into process memory and sends it to the Node
verifier over standard input. Do not print token variables, enable PowerShell
debug tracing, or put a raw token in shell history. Use a password manager for a
separate recoverable backup if required; the local encrypted file is not a
portable backup.

If the raw token and encrypted copy are unavailable, obtain approval before
rotating. After approval, run:

```powershell
powershell -NoProfile -File scripts/bootstrap-token.ps1 -Action Rotate -ApproveRotation
```

Rotation generates 32 random bytes encoded as 43 base64url characters, saves the
new token encrypted, and updates only `AUTH_BOOTSTRAP_TOKEN_HASH` in
`apps/backend/.env`. The previous bootstrap token stops working after the backend
loads the new configuration. Restart any existing backend process after rotation.
Device credentials are unaffected. The helper refuses explicitly configured
environments other than development. Review the local database destination before
using it; a development environment label alone does not establish that a Neon
branch is safe to write to.

## Live verification

`Verify` starts the compiled, unmodified NestJS application on an ephemeral
loopback port using `apps/backend/.env` and the real configured database. It does
not replace or restart a separately running development server. It checks:

- Owner identity through `GET /auth/me`.
- Registration through `POST /devices/register`, including a repeat registration.
- Authentication with each newly issued device token and hashed storage.
- Denial of device-led registration.
- Rejection after expiring the verification credential.
- Successful authentication after restoring its expiry, followed by rejection
  after revoking its device.

The script updates and deletes only devices created by that verification run.
Credential deletion cascades through the schema relation. It preserves the owner
row, creating it through registration if absent. Expiry and revocation are set
directly through Prisma because TB-019 does not expose management endpoints for
those operations. Results contain status codes and timings, with error details
suppressed to prevent credential disclosure. If verification is interrupted,
review devices named `TB-019 verification` and `TB-019 repeat verification` for
leftover test records.

## Transaction diagnostics

Prisma 7 uses the `pg` adapter's connection pool. In `PrismaService`, the pool is
limited to five connections and connection acquisition is bounded at 20 seconds.
The registration transaction separately specifies a 20-second acquisition wait
and a 15-second execution timeout. P2028 at transaction startup identifies an
acquisition/start failure; it does not establish whether the cause was a cold
connection, network delay, pool contention, or another database condition.
Migration status alone cannot verify registration. Use the live verifier before
changing timeout or pool settings, and collect sanitized timing and concurrency
evidence if the failure recurs.

## Device revocation

The owner can revoke a registered device using:

PATCH /devices/:deviceId/revoke

The endpoint requires an owner bootstrap credential with
the device:revoke permission.

Revocation is permanent and idempotent. Subsequent
authentication attempts using a revoked device credential
return HTTP 401.

Local credential removal through VS Code SecretStorage
does not revoke a device on the backend.

The live verification script tests the actual revocation
endpoint, permission enforcement, repeated revocation,
and rejection of revoked credentials.
