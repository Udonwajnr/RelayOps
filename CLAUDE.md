
# RelayOps - Engineering Instructions

## Project Overview

RelayOps is a multi-tenant enterprise workflow automation
and API integration platform.

It allows businesses to create workflows, connect external
APIs, process background jobs, manage webhooks and monitor
workflow executions.

## Architecture

This is a monorepo containing:

- frontend/: Next.js application
- backend/: Node.js and Express API
- infrastructure/: Docker and infrastructure configuration
- docs/: Technical documentation and architecture decisions
- scripts/: Benchmarking and developer scripts

## Technology Stack

Frontend:
- Next.js
- JavaScript only
- Tailwind CSS
- App Router

Backend:
- Node.js
- Express.js
- JavaScript ES modules
- PostgreSQL
- Prisma ORM
- Redis
- BullMQ
- Zod
- JWT authentication

Testing:
- Jest
- Supertest

Infrastructure:
- Docker
- Jenkins
- Prometheus
- Grafana

## Engineering Standards

1. Use JavaScript. Never introduce TypeScript.
2. Use modular, maintainable architecture.
3. Keep controllers thin and business logic in services.
4. Validate all incoming API requests.
5. Use centralized error handling.
6. Never expose secrets or credentials.
7. Implement proper authentication and authorization.
8. Use structured logging.
9. Write tests for important business logic.
10. Document all API endpoints.
11. Use database transactions where appropriate.
12. Implement retry and failure handling for background jobs.
13. Use Redis caching with deliberate invalidation strategies.
14. Design all tenant-owned resources with tenant isolation.
15. Never claim performance improvements without benchmarks.

## Development Rules

- Read existing code before modifying it.
- Do not overwrite working features unnecessarily.
- Explain architectural decisions.
- Avoid unnecessary dependencies.
- Keep frontend and backend responsibilities separate.
- Update documentation when architecture changes.
- Run relevant tests after making changes.
- Never put real credentials in source code.

## Development Philosophy

Build RelayOps as a real production-oriented SaaS.

Prioritize correctness, security, scalability, maintainability,
observability and measurable performance.

Do not generate the entire application in one step.

Work in small, reviewable phases.
