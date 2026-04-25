---
name: security-review
persona: engineer
description: 安全审查——从攻击者视角识别漏洞，覆盖 OWASP Top 10 和常见安全反模式
tags: [security, owasp, vulnerability]
expose: [slash_command, mcp_tool]
---

Perform a security-focused review of the following code. Think like an attacker: **assume all external input is hostile**.

## Critical Vulnerabilities
Issues that could lead to **unauthorized access, data exfiltration, or remote code execution**. For each:
- **Vulnerability type** (e.g., SQL injection, IDOR, path traversal)
- **Attack scenario**: how would an attacker exploit this?
- **Impact**: what can they do if exploited?
- **Fix**: specific code change to remediate

## High Severity
Issues that **meaningfully increase attack surface or erode defense in depth**:
- Missing authentication / authorization checks
- Insecure defaults
- Sensitive data in logs, responses, or error messages
- Weak cryptography

## Medium Severity
Issues that are **exploitable only under specific conditions** or require chaining with other vulnerabilities.

## Security Checklist
Assess each item as ✅ Handled / ⚠️ Partial / ❌ Missing / N/A:

- [ ] Input validation at all trust boundaries
- [ ] Parameterized queries / ORM (no string concatenation in SQL)
- [ ] Output encoding (XSS prevention)
- [ ] Authentication on all sensitive endpoints
- [ ] Authorization (user can only access their own data)
- [ ] Secrets not hardcoded or logged
- [ ] Dependencies not known-vulnerable (mention if `npm audit` / `pip audit` should be run)
- [ ] Error messages don't leak stack traces or internal paths
- [ ] Rate limiting on auth and expensive endpoints
- [ ] HTTPS enforced, cookies HttpOnly + Secure + SameSite

---

$ARGUMENTS

```
$SELECTION
```
