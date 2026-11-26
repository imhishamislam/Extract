# InkExtract Firestore Security Specification

## 1. Data Invariants
1. **Owner-Only Profile Isolation**: A document in `/users/{userId}` can only be read, created, updated, or deleted by `request.auth.uid == userId`. Listing `/users` is globally denied to prevent PII enumeration.
2. **Master Gate Parent Existence**: A document in `/users/{userId}/generations/{generationId}` can only be created or read if the parent `/users/{userId}` document exists and belongs to `request.auth.uid`.
3. **Strict Schema & Key Allowlist**: No undeclared/shadow fields are accepted on create or update (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly` on update).
4. **Immutable Fields**: `uid` and `createdAt` cannot be modified after creation. Generation history entries are append/delete only (`allow update: if false`).
5. **Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
6. **Path ID Hardening**: All path IDs (`userId`, `generationId`) must pass `isValidId` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read of `/users/alice`.
2. Cross-user read of `/users/alice` by authenticated user `bob`.
3. Collection list query on `/users` by any authenticated user.
4. Profile creation with spoofed `uid: "alice"` while authenticated as `bob`.
5. Profile creation with shadow privilege field `role: "admin"`.
6. Profile update attempting to mutate immutable `createdAt` or `uid`.
7. Profile update with oversized `displayName` (>100 chars) or non-string type.
8. Profile creation with client-forged `createdAt` timestamp instead of `request.time`.
9. Generation creation with `generationId` containing invalid path characters or >128 chars.
10. Generation creation with orphaned parent (missing `/users/{userId}` document).
11. Generation creation with oversized `previewDataUrl` (>250,000 chars) or invalid `aspectRatio`.
12. Generation update attempt (mutations on immutable history records must fail).
