# 0017. Settings for everyone

Status: accepted

## Decision

- Settings has two groups. **You** (`/settings/*`: profile, password, appearance) is open to every
  role. **Workspace** holds what changes something for everybody and stays with HR. The old
  `/account` address leads to the profile.
- The company pages keep their `/admin/*` addresses and their own server checks. The menu is not a
  permission.
- "Settings" is the page title (`h1`); the open section is an `h2` below it.
