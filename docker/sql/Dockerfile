# syntax=docker/dockerfile:1
#
# SQL Server 2022 with Full-Text Search, for compose.yaml's sql service.  Quinn's staffing_resource_free_text_search
# uses Full-Text Search when the server's FreeTextSearch:UseFullTextSearch is on, and
# mcr.microsoft.com/mssql/server doesn't include it.  Nor can it be added to that image: its engine
# isn't an apt package there, so apt would install a second one for mssql-server-fts to depend on.
# So, as Microsoft's own examples do, SQL Server and Full-Text Search are installed together from
# Microsoft's repository, at the same (latest 2022) version.  See docker/README.md.
FROM ubuntu:22.04

# The same user as the official image (uid 10001), so a sqldata volume it created still belongs to
# SQL Server here.  The packages reuse the user if it exists.
RUN groupadd --gid 10001 mssql \
 && useradd --uid 10001 --gid mssql --home-dir /var/opt/mssql --no-create-home --shell /bin/bash mssql

# SQL Server, Full-Text Search, and sqlcmd (mssql-tools18) for compose.yaml's health check.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
 && curl -fsSL https://packages.microsoft.com/keys/microsoft.asc \
      | gpg --dearmor -o /usr/share/keyrings/microsoft-prod.gpg \
 && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/22.04/mssql-server-2022 jammy main" \
      > /etc/apt/sources.list.d/mssql-server-2022.list \
 && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/22.04/prod jammy main" \
      > /etc/apt/sources.list.d/microsoft-prod.list \
 && apt-get update \
 && ACCEPT_EULA=Y apt-get install -y --no-install-recommends mssql-server mssql-server-fts mssql-tools18 \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /var/opt/mssql && chown -R mssql:mssql /var/opt/mssql

USER mssql
EXPOSE 1433
CMD ["/opt/mssql/bin/sqlservr"]
