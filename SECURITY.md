# Security policy

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Report it privately through GitHub: **Security → Report a vulnerability** on this repository (private vulnerability reporting). If that is not enabled for the repository you are reading, contact the maintainer through the profile of the repository owner.

Include what you found, how to reproduce it, and what you think the impact is. Please do not access other people's data, run denial-of-service tests, or test against a deployment you do not own.

## Scope

The API (`backend`), the web app and admin studio (`frontend/web`, `frontend/admin`) and the Flutter app (`frontend/mobile`). Third-party services (Firebase, Stripe, your SMTP provider) are out of scope: report those to the vendor.

## Supported versions

Only the latest commit on `main` is supported.

## What has and has not been reviewed

See [docs/security](docs/security/README.md): a developer review with the controls, the fixed findings and the open risks. It is **not** a penetration test.
