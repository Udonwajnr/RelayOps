// RelayOps pipeline. See docs/CI_CD.md.
//   Pull requests and branches: lint, tests, builds. No credentials are used.
//   main: the same, then push images, migrate, deploy, verify, and roll back on failure.
// Agent: label "relayops", with Node.js 22 and Docker (Buildx and Compose).
//
// Shell blocks that use a secret are single-quoted, so the shell reads it from the
// environment and Groovy never puts it into a command line or the log.
pipeline {
  agent { label 'relayops' }

  options {
    timestamps()
    timeout(time: 60, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '50'))
    skipDefaultCheckout()
  }

  environment {
    CI = 'true'
    NEXT_TELEMETRY_DISABLED = '1'
    TARGET = 'production'
    // Example: ghcr.io/your-organization/relayops. A Jenkins folder or global variable.
    IMAGE_PREFIX = "${env.RELAYOPS_IMAGE_PREFIX ?: 'relayops-ci'}"
  }

  stages {
    stage('Checkout') {
      steps {
        checkout scm
        script {
          env.VERSION = sh(script: 'git rev-parse --short=12 HEAD', returnStdout: true).trim()
          env.DEPLOY_ENABLED = sh(
            script: 'grep -Eq "\\"enabled\\": *true" "infrastructure/deploy/$TARGET.json" && echo true || echo false',
            returnStdout: true
          ).trim()
          currentBuild.description = env.VERSION
        }
      }
    }

    stage('Install') {
      parallel {
        stage('Backend dependencies') {
          steps { dir('backend') { sh 'npm ci && npx prisma generate' } }
        }
        stage('Frontend dependencies') {
          steps { dir('frontend') { sh 'npm ci' } }
        }
      }
    }

    stage('Validate') {
      failFast false
      parallel {
        stage('Backend lint') {
          steps { dir('backend') { sh 'npm run lint' } }
        }
        stage('Frontend lint') {
          steps { dir('frontend') { sh 'npm run lint' } }
        }
        stage('Backend unit tests') {
          steps { dir('backend') { sh 'npm run test:unit' } }
        }
        stage('Backend integration tests') {
          steps { sh 'sh infrastructure/ci/integration-tests.sh "relayops-ci-$EXECUTOR_NUMBER-$BUILD_NUMBER-$VERSION"' }
        }
        stage('Frontend tests') {
          steps { dir('frontend') { sh 'npm test' } }
        }
        stage('Deployment script tests') {
          steps { dir('scripts') { sh 'npm test' } }
        }
        // Only what ships. Findings in development tools are reviewed by hand:
        // see docs/SECURITY_AUDIT.md.
        stage('Dependency audit') {
          steps {
            sh 'for part in backend frontend; do (cd "$part" && npm audit --omit=dev --audit-level=moderate) || exit 1; done'
          }
        }
      }
    }

    stage('Build') {
      parallel {
        // Vercel builds what it deploys; this proves that the code builds at all.
        stage('Frontend build') {
          steps {
            dir('frontend') { sh 'NEXT_PUBLIC_API_URL=https://api.example.invalid/api/v1 npm run build' }
          }
        }
        // linux/amd64 is what Render runs.
        stage('Backend images') {
          steps {
            sh '''
              set -eu
              for target in api worker migrate; do
                docker build --platform linux/amd64 --target "$target" \
                  --build-arg "APP_VERSION=$VERSION" \
                  --label "org.opencontainers.image.revision=$(git rev-parse HEAD)" \
                  -t "$IMAGE_PREFIX-$target:$VERSION" backend
              done
            '''
          }
        }
      }
    }

    stage('Release') {
      when {
        beforeOptions true
        branch 'main'
        environment name: 'DEPLOY_ENABLED', value: 'true'
      }
      // One release at a time, and none that is older than the last one.
      options { lock(resource: 'relayops-production', inversePrecedence: true) }
      stages {
        stage('Push images') {
          environment { REGISTRY_LOGIN = credentials('relayops-registry') }
          steps {
            milestone(1)
            sh '''
              set -eu
              # A login file of its own, removed afterwards
              export DOCKER_CONFIG="$WORKSPACE_TMP/docker"
              trap 'rm -rf "$WORKSPACE_TMP/docker"' EXIT
              mkdir -p "$DOCKER_CONFIG"
              echo "$REGISTRY_LOGIN_PSW" | docker login "${IMAGE_PREFIX%%/*}" -u "$REGISTRY_LOGIN_USR" --password-stdin
              for target in api worker migrate; do
                image="$IMAGE_PREFIX-$target"
                docker push "$image:$VERSION"
                # A tag can be moved, a digest cannot: deploy exactly what was tested.
                docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image:$VERSION" \
                  | grep "^$image@" | head -n 1 > "$WORKSPACE_TMP/$target.ref"
                test -s "$WORKSPACE_TMP/$target.ref"
              done
            '''
          }
        }

        stage('Migrate database') {
          environment {
            MIGRATION_DATABASE_URL = credentials('relayops-production-migration-database-url')
            DATABASE_URL = credentials('relayops-production-database-url')
          }
          steps {
            // -e without a value takes it from the environment. A failure stops
            // the release while the old version keeps running.
            sh 'docker run --rm --platform linux/amd64 -e MIGRATION_DATABASE_URL -e DATABASE_URL "$IMAGE_PREFIX-migrate:$VERSION"'
          }
        }

        stage('Deploy backend and verify') {
          environment {
            RENDER_API_KEY = credentials('relayops-render-api-key')
            METRICS_TOKEN = credentials('relayops-production-metrics-token')
          }
          steps {
            // Worker, API, health checks. Rolls both back if any of it fails.
            sh '''
              node scripts/deploy/cli.js deploy "$TARGET" --version "$VERSION" \
                --api-image "$(cat "$WORKSPACE_TMP/api.ref")" \
                --worker-image "$(cat "$WORKSPACE_TMP/worker.ref")"
            '''
          }
        }

        stage('Deploy frontend') {
          environment {
            VERCEL_TOKEN = credentials('relayops-vercel-token')
            VERCEL_ORG_ID = credentials('relayops-vercel-org-id')
            VERCEL_PROJECT_ID = credentials('relayops-vercel-project-id')
          }
          steps {
            // The project's root directory on Vercel is "frontend", so this runs from the top.
            sh 'npx --yes vercel@69.10.0 deploy --prod --yes'
          }
        }

        stage('Verify production') {
          environment { METRICS_TOKEN = credentials('relayops-production-metrics-token') }
          steps {
            sh 'node scripts/deploy/cli.js verify "$TARGET" --version "$VERSION" --with-frontend'
          }
        }
      }
    }
  }

  post {
    success {
      script {
        if (env.BRANCH_NAME == 'main' && env.DEPLOY_ENABLED != 'true') {
          echo 'NOT DEPLOYED: infrastructure/deploy/production.json is not enabled.'
        }
      }
    }
    failure {
      echo 'Failed. If the Release stage had started, read docs/ROLLBACK.md.'
    }
    always {
      sh 'for target in api worker migrate; do docker image rm "$IMAGE_PREFIX-$target:$VERSION" >/dev/null 2>&1 || true; done'
      deleteDir()
    }
  }
}
