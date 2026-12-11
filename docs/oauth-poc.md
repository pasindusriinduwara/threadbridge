# TB-018 — Authenticated MCP Proof of Concept

## Objective

Verify authenticated communication between ChatGPT and
ThreadBridge using OAuth and MCP.

## Technology Stack

- Auth0 Authorization Server
- Authorization Code Flow with PKCE
- MCP Streamable HTTP
- Express (isolated PoC only)
- jose for JWT verification
- ngrok for HTTPS connectivity

## Security Controls

- JWT signature verification using JWKS
- Issuer and audience validation
- Token expiration validation
- Owner subject validation
- OAuth client ID validation
- Scope-based authorization

## Verified Result

ChatGPT successfully executed the verification tool and returned:

THREADBRIDGE_OAUTH_SUCCESS

## Lessons Learned

- The Auth0 issuer must include the trailing slash.
- The API identifier must match the MCP resource URL.
- OAuth callback URLs must match exactly.
- OAuth login success does not guarantee MCP authentication success.

## Future Integration

Integrate the verified OAuth architecture into the existing
NestJS Backend during E07.

The isolated PoC does not change the original MVP architecture.
Production integration and comprehensive negative security tests
remain pending.
