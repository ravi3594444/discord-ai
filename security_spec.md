# Relay Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants
1. **Strict Ownership & Zero Blanket Reads**: Only the authenticated, email-verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) can read or write `/users/{userId}` or `/users/{userId}/private/{docId}`. No `list` queries are permitted on either collection.
2. **PII Isolation (Split Collection)**: Email addresses are strictly isolated inside `/users/{userId}/private/account` and forbidden from appearing on `/users/{userId}`.
3. **Master Gate Relational Integrity**: Creating or updating `/users/{userId}/private/account` verifies that `/users/{userId}` exists (or is created atomically in the same batch via `existsAfter`).
4. **Schema & Boundary Integrity**: All string fields have explicit min/max length bounds matching `firebase-blueprint.json`, enum fields (`status`, `theme`, `threadStyle`) accept only allowlisted literals, and shadow/ghost fields are rejected via `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
5. **Immutable & Server-Enforced Temporal Fields**: `uid` and `createdAt` can never change after creation; `createdAt` on create and `updatedAt` / `lastSignInAt` on writes must strictly equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read**: `GET /users/uid_alice` with `auth = null` -> `PERMISSION_DENIED`.
2. **Cross-User Profile Read**: `GET /users/uid_alice` authenticated as `uid_bob` -> `PERMISSION_DENIED`.
3. **Cross-User PII Read**: `GET /users/uid_alice/private/account` authenticated as `uid_bob` -> `PERMISSION_DENIED`.
4. **Unverified Email Write**: `CREATE /users/uid_alice` where `email_verified = false` -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Create**: `CREATE /users/uid_alice` as `uid_alice` with `{ uid: "uid_bob", ... }` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection on Create**: `CREATE /users/uid_alice` with extra ghost field `{ isAdmin: true }` -> `PERMISSION_DENIED`.
7. **Shadow Field Injection on Update**: `UPDATE /users/uid_alice` adding `{ role: "admin" }` -> `PERMISSION_DENIED`.
8. **Immutable Field Tampering**: `UPDATE /users/uid_alice` modifying `createdAt` or `uid` -> `PERMISSION_DENIED`.
9. **Value Poisoning (Oversized String)**: `UPDATE /users/uid_alice` setting `displayName` to a 500-char string -> `PERMISSION_DENIED`.
10. **Invalid Enum / Handle Regex**: `UPDATE /users/uid_alice` setting `status: "superadmin"` or `handle: "BAD HANDLE!"` -> `PERMISSION_DENIED`.
11. **Client Timestamp Forgery**: `CREATE /users/uid_alice` passing a backdated timestamp instead of `request.time` -> `PERMISSION_DENIED`.
12. **Collection Enumeration (`list`) & Invalid Path ID**: `LIST /users` or `CREATE /users/uid_alice/private/other_doc` -> `PERMISSION_DENIED`.
