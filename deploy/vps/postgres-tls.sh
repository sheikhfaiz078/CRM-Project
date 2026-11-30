#!/bin/sh
# Starts PostgreSQL with TLS. The certificate and key are made once by setup-server.sh (in
# secrets/db-tls) and copied here because PostgreSQL requires its key to be owned by the postgres
# user and readable by nobody else.
set -eu
mkdir -p /var/lib/postgresql/tls
cp /tls-source/server.crt /tls-source/server.key /var/lib/postgresql/tls/
chown -R postgres:postgres /var/lib/postgresql/tls
chmod 600 /var/lib/postgresql/tls/server.key
exec docker-entrypoint.sh postgres \
  -c ssl=on \
  -c ssl_cert_file=/var/lib/postgresql/tls/server.crt \
  -c ssl_key_file=/var/lib/postgresql/tls/server.key
