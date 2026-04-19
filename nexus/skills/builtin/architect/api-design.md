---
name: api-design
persona: architect
description: API 设计评审——一致性、可演进性、开发者体验和常见 REST/RPC 设计陷阱
tags: [api, design, rest, http]
expose: [slash_command, mcp_tool]
---

Review or design the following API specification. Good APIs are **easy to use correctly and hard to use incorrectly**.

## Resource Modeling
- Are resources named as **nouns, not verbs**? (`/orders` not `/getOrders`)
- Do resources represent the domain model or the implementation? (domain is better)
- Are relationships between resources expressed clearly?

## HTTP Semantics
- Are HTTP methods used correctly? (GET safe+idempotent, PUT idempotent, POST neither)
- Are status codes semantically correct? (201 vs 200, 404 vs 403, 400 vs 422)
- Is pagination implemented? What strategy? (cursor preferred over offset for large sets)
- Are filters, sorting, and field selection consistent across endpoints?

## Request / Response Design
- Are request bodies consistent in naming convention? (camelCase or snake_case — pick one)
- Is the response envelope consistent? (`data`, `error`, `meta` structure)
- Are nullable fields vs. absent fields handled intentionally?
- Are error responses structured and machine-readable?

```json
// Good error response
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Human readable message",
    "details": [{ "field": "email", "issue": "invalid format" }]
  }
}
```

## Versioning & Evolution
- How is versioning handled? (URL path `/v1/` vs. header — URL path is more debuggable)
- Which changes are **non-breaking** (additive) vs. **breaking** (require a new version)?
- Is there a deprecation strategy?

## Security
- Which endpoints require authentication?
- Is authorization checked at the resource level (not just the endpoint level)?
- Are bulk/batch endpoints rate-limited?

## Developer Experience
- Are the most common use cases achievable in 1–2 API calls?
- Is the API consistent enough that a developer can guess correctly?
- What would the SDK / client code look like for the primary use case? (Write it out)

---

$ARGUMENTS

$SELECTION
