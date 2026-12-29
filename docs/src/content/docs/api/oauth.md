---
title: OAuth
description: Let people connect your app to their own account, or get a token with a secret.
sidebar:
  order: 10
---

With OAuth, an app sends a token that works for one hour, instead of the same key each time. Vocator follows the
[draft of OAuth 2.1](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/), so most libraries for OAuth work with it.

Someone first [makes the app](../use/apps.md#connect-with-oauth) in Vocator, with **OAuth**. You then get a client ID, and a
secret if the app can keep one safe. Apps cannot register themselves.

| What a library asks for | Value                                                       |
| ----------------------- | ----------------------------------------------------------- |
| Authorization URL       | `https://vocator.example.com/auth/connect`                  |
| Token URL               | `https://vocator.example.com/api/oauth/token`               |
| Revocation URL          | `https://vocator.example.com/api/oauth/revoke`              |
| PKCE                    | Always, with `S256`                                         |
| Scopes                  | None needed. Someone chooses in Vocator what the app may do |

Many libraries find these addresses themselves, at `/.well-known/oauth-authorization-server`.

## Work for a user

### 1. Send someone to Vocator

Make a random text of 43 to 128 letters and digits, the `code_verifier`, and keep it. Send the person's browser to the
authorization URL with:

| Name                    | Value                                                 |
| ----------------------- | ----------------------------------------------------- |
| `response_type`         | `code`                                                |
| `client_id`             | The client ID                                         |
| `redirect_uri`          | One of the redirect URLs of the app, exactly the same |
| `code_challenge`        | The SHA-256 of the `code_verifier`, as base64url      |
| `code_challenge_method` | `S256`                                                |
| `state`                 | A random text. Check that you get the same one back   |

They sign in, see what your app wants, and allow it or not. Then they come back to your `redirect_uri` with a `code`, or
with an `error` such as `access_denied`. Who allowed your app before comes back at once, except when the app has no secret.

### 2. Exchange the code for tokens

Do this within 10 minutes, from your server. A code works once.

```bash
curl https://vocator.example.com/api/oauth/token \
  --user "$CLIENT_ID:$CLIENT_SECRET" \
  --data-urlencode "grant_type=authorization_code" \
  --data-urlencode "code=$CODE" \
  --data-urlencode "code_verifier=$CODE_VERIFIER" \
  --data-urlencode "redirect_uri=https://agenda.example.com/back"
```

You can also send `client_id` and `client_secret` in the form. An app without a secret only sends `client_id`.

```json
{
  "access_token": "voc_access_…",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "voc_refresh_…",
  "scope": "api offline_access"
}
```

### 3. Send requests

Send the access token as you would [send a key](start.md#2-send-a-request):

```bash
curl https://vocator.example.com/api/v1/app \
  --header "Authorization: Bearer $ACCESS_TOKEN"
```

In the answer, `user` says who the app works for.

### 4. Renew the token

After an hour, the answer is `token-ended`. Get a new one with the refresh token:

```bash
curl https://vocator.example.com/api/oauth/token \
  --user "$CLIENT_ID:$CLIENT_SECRET" \
  --data-urlencode "grant_type=refresh_token" \
  --data-urlencode "refresh_token=$REFRESH_TOKEN"
```

You get a new refresh token too. Keep that one, because the old one stops. When an old one is used again, someone may have
stolen it. All tokens that came from it then stop, and the person has to connect again. So never renew the same token
twice at the same time.

A refresh token works for 30 days. When you renew at least once in that time, the connection stays.

## Work without a user

Exchange the secret for a token. There is no refresh token: ask for a new one after an hour.

```bash
curl https://vocator.example.com/api/oauth/token \
  --user "$CLIENT_ID:$CLIENT_SECRET" \
  --data-urlencode "grant_type=client_credentials"
```

## What the app can do

An app without a user can do what someone chose for it, with everyone's items.

One that works for a user can only do what both the app and that person may do. Vocator looks at this again with every
request, so `permissions` in the answer of `GET /app` can change.

- When either of them may not do it, the answer is `not-allowed`.
- When someone may only see their own contacts, the app only gets those. Any other gives `no-contact`.
- When you send a contact that exists, and the person may not change it, it is refused with `contact-not-yours`.
- A new contact without an owner becomes one of that person.
- The timeline of a contact names both the app and the person.

## When a token stops

| What happened                                       | The answer    | What to do                   |
| --------------------------------------------------- | ------------- | ---------------------------- |
| The hour is over                                    | `token-ended` | Renew it                     |
| The secret was replaced, and the old one stopped    | `token-ended` | Renew it with the new secret |
| The person disconnected the app, or is switched off | `key-unknown` | Let them connect again       |
| The last day of the app has passed                  | `app-expired` | Ask who made the app         |

Errors of the token URL look different from [those of the API](errors.mdx), because OAuth prescribes that:

```json
{ "error": "invalid_grant", "error_description": "…" }
```

## Disconnect

When someone disconnects Vocator in your app, send the refresh token to the revocation URL. The connection then also goes
away in Vocator.

```bash
curl https://vocator.example.com/api/oauth/revoke \
  --user "$CLIENT_ID:$CLIENT_SECRET" \
  --data-urlencode "token=$REFRESH_TOKEN"
```
