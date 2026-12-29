#!/bin/sh
# Runs the integration tests against throwaway services.
#   sh infrastructure/ci/integration-tests.sh [project-name]
set -eu
cd "$(dirname "$0")/../.."
project=${1:-relayops-ci}
# Where this machine's Docker publishes ports. Differs when Jenkins is a container.
host=${CI_SERVICES_HOST:-127.0.0.1}
compose() { docker compose -p "$project" -f infrastructure/ci/docker-compose.yml "$@"; }
trap 'compose down -v --remove-orphans' EXIT
trap 'exit 1' INT TERM
compose up -d --wait
port() { compose port "$1" "$2" | sed 's/.*://'; }
TEST_OWNER_DATABASE_URL="postgresql://relayops:relayops_ci_password@$host:$(port postgres 5432)/relayops_test"
TEST_REDIS_URL="redis://$host:$(port redis 6379)"
export TEST_OWNER_DATABASE_URL TEST_REDIS_URL
# In a subshell: the cleanup above uses paths from the root.
(cd backend && npm run test:integration)
