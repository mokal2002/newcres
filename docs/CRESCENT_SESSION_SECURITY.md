# Crescent — Server-Side Session Security Architecture

## 1. Overview

Crescent uses a **hybrid server-backed JWT session model**:
- On authentication (`POST /api/auth/login`, `POST /api/auth/register`), the server creates a `Session` record in PostgreSQL (`prisma/migrations/0004_server_sessions`) and embeds its unique `id` (`sid` / `jti`) and `sub` (`userId`) inside an HS256-signed JWT stored in the `truelysell_session` HTTP-only cookie (`sameSite: "lax"`, `secure: true` in production, 7-day TTL).
- **No raw JWTs are stored in PostgreSQL.** Only the server-generated `Session.id`, `userId`, `expiresAt`, `revokedAt`, `revokedReason`, `lastSeenAt`, masked `ipAddress`, and truncated `userAgent` are persisted.

## 2. Request Validation (`src/lib/auth.ts`)

Every protected API route and server-side check uses `getSessionContext()` / `getSessionUser()` / `requireAuth()` / `requireRole()`:
1. Verify JWT signature and expiration via `jose` (`verifySessionToken`).
2. Require `sid` (`jti`) and `sub` claims.
3. Look up `Session` by `id = sid` and join `User`.
4. Confirm:
   - `session !== null`
   - `session.userId === payload.sub`
   - `session.revokedAt === null`
   - `session.expiresAt > now`
   - `session.user.isActive === true`
5. Throttled `lastSeenAt` update (at most once per 60 seconds).

### Legacy Token Migration Behavior
- Any pre-Phase-B3 JWT issued without a `sid` claim is rejected (`401` / `null` session), requiring users with older cookies to sign in once so a server-backed `Session` record is created.

## 3. Revocation Triggers

| Trigger | Endpoint / Helper | Revocation Scope |
|---|---|---|
| User Logout | `POST /api/auth/logout` | Current session (`USER_LOGOUT`) + clear cookie |
| Revoke Individual Session | `DELETE /api/auth/sessions?id=<id>` | Target session owned by user (`USER_REVOKED_SESSION`) |
| Sign Out Other Devices | `DELETE /api/auth/sessions?scope=others` | All user sessions except current (`USER_REVOKED_OTHER_SESSIONS`) |
| Password Change | `POST /api/auth/change-password` | All user sessions (`PASSWORD_CHANGED`) + clear cookie |
| Password Reset | `PUT /api/auth/forgot-password` | All user sessions (`PASSWORD_RESET`) |
| Admin Suspension | `PATCH /api/admin/users` (`isActive: false`) | All user sessions (`ACCOUNT_SUSPENDED`) |
| Admin Role Change | `PATCH /api/admin/users` (role updated) | All user sessions (`ROLE_CHANGED`) |
| Account Deletion Approval | `PATCH /api/admin/deletion-requests` | All user sessions (`ACCOUNT_DEACTIVATED`) |
| Staff Deactivation / Removal | `PATCH` / `DELETE /api/staff` | Staff user sessions (`STAFF_DEACTIVATED` / `STAFF_DELETED`) |

## 4. Session Management UI

- `<SessionsManagerCard />` (`src/components/security/sessions-manager-card.tsx`) is mounted in:
  - Customer / Provider / Staff Dashboard -> **Profile Settings** (`src/components/dashboard/profile-panel.tsx`)
  - Admin / Super Admin -> **Account Settings** (`src/app/admin/account-settings/page.tsx`)
- Users can view active sessions, browser/OS summary, last active timestamp, masked network address, revoke individual sessions, or sign out all other sessions. Cross-user access is blocked server-side (`404`).

## 5. Session Cleanup

- `cleanupExpiredSessions(limit)` (`src/lib/auth.ts`) deletes bounded batches (default `500`, max `1000`) of expired sessions (`expiresAt < now`) or sessions revoked more than 30 days ago.
- Exposed to `SUPER_ADMIN` only via `POST /api/admin/system` (`kind: "cleanup-sessions"`), recorded in `AuditLog`. Never touches audit or financial tables.
