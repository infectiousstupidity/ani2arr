# Security policy

## Reporting a vulnerability

**Please report vulnerabilities privately**, not in a public issue. Use
[GitHub private vulnerability reporting](https://github.com/infectiousstupidity/ani2arr/security/advisories/new)
or email [infectiousstupidity@proton.me](mailto:infectiousstupidity@proton.me).

Only the [latest released version](https://github.com/infectiousstupidity/ani2arr/releases/latest)
is supported for security fixes. Reports are handled on a best-effort basis.

Include the following when available:

- ani2arr, browser and operating system versions, plus the affected provider and version
- steps to reproduce, expected and actual behavior, and security impact
- a minimal example or proof of concept using synthetic data

Remove API keys, tokens, passwords, cookies, private hostnames and private IP
addresses from reports, screenshots and logs.

## Security scope

Examples of issues to report:

- Exposed credentials, requests sent to unintended hosts or excessive permissions
- Unsafe handling of provider URLs or data from AniList, AniChart, MyAnimeList,
  Jikan, AniBridge or a configured provider
- Cross-site scripting in the extension UI or privilege escalation through content scripts
- Tampered or misleading release artifacts

See the [privacy policy](PRIVACY.md) for expected data flows and permissions.

## Out of scope

Reports generally need a reproducible security impact in ani2arr itself.
Compromised browser profiles, malicious extensions, compromised or unsecured
provider servers, social engineering and denial of service against external
services are normally out of scope.

## Disclosure process

The maintainer will review the report, try to reproduce it and prepare a fix
for accepted issues. Please allow users time to update after the fix is
released before disclosing details publicly. There is no guaranteed response
or fix time.
