# Local Account Password Reset

## Access And Flow

- Only an authenticated ADMIN who has completed any mandatory password change may reset passwords.
- User Management > Actions > Set / Reset Password is available for LOCAL accounts only, including other ADMIN accounts.
- The administrator enters and confirms a new temporary password. Existing password policy applies: at least 6 characters, uppercase, lowercase, number, special character, and at most 72 UTF-8 bytes.
- Resetting a password does not activate blocked accounts, change roles, or change warehouse permissions.
- Resetting increments the account session version, invalidating existing sessions immediately.
- The next login with the temporary password is restricted to password change, identity and logout endpoints. Protected pages redirect to `/change-password`.
- The user must enter the temporary password and choose a different password. Successful changes clear the mandatory flag, invalidate sessions again and require a new login.
- Audit records identify the target and resetting administrator, never the plaintext password or hash.
- AD passwords remain managed by Active Directory and cannot be reset here.

## Deployment

1. Back up the production database through the approved operational process.
2. Stop or drain application instances during deployment.
3. Run `npx prisma migrate deploy` against the intended deployment database. Migration `202612140001_local_password_reset` adds two columns with backward-compatible defaults; it does not reset any existing password.
4. Run `npx prisma generate`, then `npm run build` and restart all application instances.
5. Smoke-test with a dedicated LOCAL test account: reset, reject an old session, log in using the temporary password, confirm restricted access, change password, then log in again.

Do not run fixture seeds or integration tests against production. PostgreSQL integration tests use a disposable database and roll back password-test fixtures.
