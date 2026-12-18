# Device Identification and Audit Trail

## Scope and delivery order
This specification is approved for the Self Monitoring Sheet project. The device-registration interface and audit event vocabulary may be developed before authentication, but actual device enrollment, account binding, server authorization, and native Android identity collection must be completed only in the final Login / Authentication / Database Security phase. Do not change the login system before that phase.

## Device identity
- Generate and persist an app-scoped installation identifier (random UUID) on first launch. Treat it as an installation ID, not proof of a physical handset.
- On Android, collect a platform-supported app-scoped identifier where available (for example Android ID) through a native Android bridge. Store the identifier type and value; do not describe it as IMEI.
- Record device brand, model, Android version, app version, and registration timestamp where available.
- IMEI is optional and may be unavailable. Ordinary third-party Android apps generally cannot read IMEI on modern Android without privileged, device-owner, or carrier permissions. Never promise automatic IMEI collection on every phone. If unavailable, record an explicit unavailable reason, not a fabricated value.
- Do not use IMEI as the sole identity or authentication factor.

## Enrollment and binding
- First authenticated sign-in from an unregistered installation creates a device enrollment request.
- Store employee/user ID, installation ID, platform identifier type/value, device metadata, created timestamp, and status.
- Device status: Pending, Approved, Rejected, Revoked.
- A configured authorized role approves or rejects a request. Replacements/revocations retain the full previous device history.
- Define the allowed number of devices per account in final security policy; do not silently assume a limit.
- A changed device must not silently overwrite the prior binding.

## Mandatory audit events
Record append-only events for Device Registration Requested, Device Approved, Device Rejected, Device Unlinked/Revoked, Device Replaced, and Device Sign-in Attempt (success or denied).
Each event includes Audit ID, timestamp (server generated), actor user ID and role, target employee/account, action, device record ID, installation ID, identifier type/value when available, IMEI only if lawfully and technically available, brand/model/OS/app version, old and new binding/status, reason, approver, and linked prior event when relevant.
Never log passwords, OTPs, access tokens, refresh tokens, or other secrets.

## Security and privacy
- Device enrollment and audit writes must be enforced server-side with role-based authorization and row-level security; hiding buttons in the UI is not security.
- Audit events are append-only. No ordinary user or administrator can edit/delete an event. Corrections are new linked events. Rollback/revocation actions themselves are audited.
- Restrict device metadata and IMEI visibility to explicitly authorized administrative roles; expose only the minimum needed to operational roles.
- Encrypt transport and protect stored identifiers. Establish retention and privacy notice before production.
- Device identifiers can be reset or spoofed; device binding is a risk signal/control, not an absolute guarantee of handset identity.

## Current preview status
The Audit Trail preview includes a clearly marked illustrative Device Registered event and device metadata columns in Excel export. These are sample values only. No real phone identifier is currently collected, no device is actually bound to an account, and no live server audit record is written until the final security/database phase.
