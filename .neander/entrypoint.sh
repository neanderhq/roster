#!/bin/sh
set -eu
if [ -f /run/secrets/neander_environment ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$line" ] || continue
    case "$line" in *=*) ;; *) exit 1 ;; esac
    key=${line%%=*}
    case "$key" in
      DATABASE_URL|MIGRATION_DATABASE_URL|MAINTENANCE_MODE|APP_URL|EMAIL_TRANSPORT|DEMO_PASSWORD|AWS_REGION|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN|AWS_CREDENTIAL_EXPIRATION|AWS_SES_CONFIGURATION_SET|NEANDER_EMAIL_FROM|NEANDER_EMAIL_API_URL|AWS_SCHEDULER_GROUP|AWS_SCHEDULER_EXECUTION_ROLE_ARN|AWS_LAMBDA_EXECUTION_ROLE_ARN|AWS_LAMBDA_FUNCTION_PREFIX|ROSTER_OUTBOX_FUNCTION_ARN|JOBS_SECRET|BETTER_AUTH_SECRET) export "$line" ;;
      *) exit 1 ;;
    esac
  done < /run/secrets/neander_environment
fi
exec "$@"
