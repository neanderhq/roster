#!/bin/sh
set -eu
if [ -f /run/secrets/neander_environment ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$line" ] || continue
    case "$line" in *=*) ;; *) exit 1 ;; esac
    key=${line%%=*}
    case "$key" in
      DATABASE_URL|MIGRATION_DATABASE_URL|MAINTENANCE_MODE|APP_URL|EMAIL_TRANSPORT|RESEND_API_KEY|EMAIL_FROM|JOBS_SECRET|BETTER_AUTH_SECRET) export "$line" ;;
      *) exit 1 ;;
    esac
  done < /run/secrets/neander_environment
fi
exec "$@"
