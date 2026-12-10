# SSRF Protection & Target Validation (`packages/monitoring`)

## Threat Model

Allowing arbitrary user-supplied URLs and hostnames without validation creates Server-Side Request Forgery (SSRF), internal port scanning, and cloud instance metadata credential theft vectors.

## Defense-in-Depth Controls

1. **Strict Scheme & Syntax Enforcement**:
   - Website and API monitors allow only `http://` and `https://` (`HTTPS` enforces `https://`).
   - URLs containing embedded credentials (`user:pass@host`) are rejected immediately.
   - Reserved hostnames (`localhost`, `metadata.google.internal`, `*.local`, `*.internal`) are rejected.

2. **DNS Pre-Resolution & Dual-Stack IP Blocking**:
   - Resolves both IPv4 (`A`) and IPv6 (`AAAA`) records before connecting.
   - Rejects targets resolving ANY address inside prohibited IPv4 or IPv6 ranges:
     - IPv4: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16` (cloud IMDS), `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `224.0.0.0/4`, `240.0.0.0/4`.
     - IPv6: `::/128`, `::1/128`, `fc00::/7` (ULA), `fe80::/10` (link-local), `ff00::/8` (multicast), `::ffff:0:0/96` (IPv4-mapped unwrapped & checked against IPv4 rules), `2001:db8::/32`, `2001::/32`, `2002::/16`.

3. **DNS Rebinding Mitigation (`createPinnedLookup`)**:
   - The validated IP list is injected directly into Node's `http.request`, `https.request`, `tls.connect`, and `net.createConnection` `lookup` callback so sockets cannot re-resolve to internal IPs between validation and dial time.

4. **Redirect Validation & Resource Caps**:
   - Redirects are disabled by default (`followRedirects: false`). When enabled, every `Location` target passes full `validateMonitorTarget` inspection up to a maximum of 3 hops.
   - HTTP responses are bounded (`MAX_HTTP_RESPONSE_BYTES`, default 1 MB) and response bodies are never stored.

5. **Target Ownership Confirmation & Domain Verification**:
   - Monitor creation and test probes require `authorizedTargetConfirmed: true`.
   - Sub-minute intervals (`< 60s`) require a verified TXT record (`_watchtower.<domain>`) via `/api/v1/organizations/:organizationId/domains`.
