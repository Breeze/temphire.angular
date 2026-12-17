# TempHire in Docker

Runs TempHire, Angular client and server in one image, next to SQL Server, with Docker Compose:

```
https://localhost:8443  ──►  app  (TempHire.Server, serving the Angular build)  ──►  sql  (SQL Server 2022, with Full-Text Search)
                               │
                               └──► Ollama on this machine (host.docker.internal:11434), or Claude
```

It runs the server the way it would run anywhere real: in the **Production** environment, over
**HTTPS**, with OpenIddict's keys from certificate files and the databases in their own container.
It is still a local setup: SQL Server's Developer edition, the ASP.NET Core development certificate
for HTTPS, and secrets in files in your user profile, outside the repository.

[temphire.react](https://github.com/Breeze/temphire.react/blob/main/docker/README.md) has the same
setup on `https://localhost:8444`, with its own containers and volumes, so both can run at once.  The two share their secrets: create them once, from either
repository.

## Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/), running Linux containers.
- The .NET SDK (for `dotnet dev-certs`), and a trusted ASP.NET Core development certificate:
  `dotnet dev-certs https --check --trust` says so; `dotnet dev-certs https --trust` creates one.
- For Quinn: Ollama running on this machine with `qwen3:4b-instruct` (as for the normal setup), or
  an Anthropic API key.

## Running it

From the repository root, in PowerShell:

```powershell
.\docker\New-TempHireSecrets.ps1
docker compose up --build -d
```

Then open <https://localhost:8443> and sign in as one of the sample users, for example
`anna@harbor.test` with the password `password`.  The sign-in page doesn't list them: that's for
Development only.

The first build takes a few minutes: it builds the SQL Server image as well (see below).  The first
start takes another minute: SQL Server initializes, then the server creates and seeds both
databases and their full-text indexes.  `docker compose logs -f app` shows it.

## SQL Server with Full-Text Search

Quinn's search of the people's summaries and past jobs (*Who speaks French?*) uses SQL Server
Full-Text Search here, rather than the keyword search the server uses by default; see
[Full-Text Search or keyword search](../README.md#full-text-search-or-keyword-search).
`compose.yaml` turns it on for the app (`FreeTextSearch__UseFullTextSearch`), and the server
creates the full-text catalog and indexes at startup, in new databases and existing ones alike.

Microsoft's image, `mcr.microsoft.com/mssql/server`, doesn't include Full-Text Search, and it can't
be added to it: SQL Server isn't installed there as an apt package, so installing
`mssql-server-fts` would install a second SQL Server for it to depend on.  So `docker/sql/Dockerfile`
builds the image `temphire-angular-sql` the way Microsoft's own examples do: Ubuntu 22.04 with
`mssql-server`, `mssql-server-fts` and `mssql-tools18` (`sqlcmd`, for the health check) from
Microsoft's package repository, installed together so their versions match, at the latest SQL
Server 2022 update.  Its `mssql` user has the same user id as in Microsoft's image (10001), so a
`sqldata` volume Microsoft's image created works with it as it is.

- **Updates.**  The packages come from the repository when the image is built and are then cached
  like any other layer.  For the latest SQL Server 2022 update, rebuild it without the cache:
  `docker compose build --no-cache sql`, then `docker compose up -d`.
- **Checking it.**  `SELECT SERVERPROPERTY('IsFullTextInstalled')` returns 1, and the app's log
  says "Creating the full-text indexes for Quinn's free-text search." the first time it starts on
  a database without them.
- **The keyword search instead.**  Set `FreeTextSearch__UseFullTextSearch` to `"false"` in
  `compose.yaml` (it is in `environment`, which `app.env` can't override), and run
  `docker compose up -d`.  The indexes stay in the database, unused.

## What the script creates

`New-TempHireSecrets.ps1` writes what the repository doesn't hold to `~/.temphire/docker`
(`%USERPROFILE%\.temphire\docker`), outside the repository, so nothing secret sits in the working
tree where a commit, a stash or a copy of the folder could pick it up.  temphire.react has the same
script and uses the same folder.

| File | What |
|---|---|
| `sql.env` | The SQL Server `sa` password, for the `sql` container |
| `app.env` | The `app` container's secrets: the connection strings (with the `sa` password) and the certificate passwords; and where Quinn's Claude settings go |
| `certs/https.pfx` | The ASP.NET Core development certificate (`CN=localhost`), for HTTPS; Windows trusts it, so the browser does |
| `certs/trusted/localhost.crt` | Its public part, so the container trusts it too (see below) |
| `certs/signing.pfx`, `encryption.pfx` | Self-signed keys for OpenIddict's tokens (the server's `OAuthCertificates`) |

`compose.yaml` reads the two env files with `env_file` and mounts `certs` into the app container.
For another folder, set `TEMPHIRE_DOCKER_SECRETS` to it, for both the script (or pass `-Path`) and
`docker compose`.

The script keeps what exists; `-Force` recreates the certificates.  A new signing key invalidates
every token, so everyone signs in again, in both versions.  To start over with new passwords,
delete `sql.env` and `app.env` and run `docker compose down -v` too, in temphire.react as well if
you run it there: each SQL Server keeps the `sa` password it first started with in its `sqldata`
volume, and removing that volume deletes its databases as well.

**Why the container trusts the development certificate.**  Quinn calls the server's own `/mcp`
endpoint at `https://localhost:8443` from inside the container, where Windows' certificate trust
doesn't reach.  `SSL_CERT_DIR` in `compose.yaml` adds `certs/trusted` to the system's CAs.
With a certificate from a public CA, drop that line.

## Quinn

- **Ollama** (the default): the container reaches Ollama on Windows at `host.docker.internal`.
- **Claude**: uncomment these two lines in `app.env`, add your key, and run `docker compose up -d`
  again:

  ```
  Agent__Provider=Claude
  Agent__Claude__ApiKey=<your key>
  ```

  The container doesn't see the server's user secrets, so the key has to be in `app.env`.  Quinn's
  budgets apply as usual.

## Data, stopping and starting over

- The databases live in the `sqldata` volume and survive `docker compose down` and rebuilds.
- ASP.NET Core's data protection keys (the sign-in cookie, antiforgery) live in the
  `dataprotection` volume, so a restart doesn't sign everyone out of the sign-in page.
- `docker compose stop` stops both containers; `docker compose start` starts them again.
  Started another way (Docker Desktop, `docker start`), the app doesn't wait for SQL Server: it may
  crash and restart once or twice before it comes up.
- `docker compose down` removes the containers; `docker compose down -v` also deletes the volumes,
  databases included, so the next start seeds them afresh.
- After changing the code, `docker compose up --build -d` rebuilds the image and replaces the app
  container.

## Taking it further

This is a production-*like* setup, not a production deployment.  For one:

- Use a certificate from a real CA for HTTPS, and drop `SSL_CERT_DIR`.
- Keep the certificates and passwords in a secret store (Azure Key Vault, Docker secrets), not in
  files in a user profile.
- Use a SQL Server edition licensed for production, or Azure SQL; set `ConnectionStrings__*` in
  `app.env`.  Keep `FreeTextSearch__UseFullTextSearch` on only if that server has Full-Text Search:
  without it, the app stops at startup and says so.
- Set `OAuth__Origins__0` to the public address; behind a proxy that terminates TLS, see the
  server's README on origins and forwarded headers.
