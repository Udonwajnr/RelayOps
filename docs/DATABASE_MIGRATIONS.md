# Database migrations

## The one way to migrate

`backend/scripts/setup-database.js` is used everywhere: `npm run db:setup` in development, the `migrate` image in production, and the tests. It can be repeated safely and

1. runs `prisma migrate deploy` as the owner, which applies the missing migrations in order
2. creates the restricted user named in `DATABASE_URL`, or updates its password
3. lets that user read the list of applied migrations
4. updates the connector catalog

**Never use `prisma db push` in production.** It changes tables without a record, may drop columns, and does not know the row-level security policies, which exist only in the SQL files. `prisma migrate dev` is for development: it may reset the database.

## Two users, two addresses

| Variable | User | Neon host | Used by |
| --- | --- | --- | --- |
| `MIGRATION_DATABASE_URL` | Owner | Direct | Migrations and backups |
| `DATABASE_URL` | Restricted, row-level security applies | Pooled (`-pooler`) | API and worker |

- Migrations need the direct host: Prisma takes a session lock, which a transaction pooler cannot hold.
- The API works behind the pooler because it sets the organization with `set_config(…, true)`, which ends with the transaction.
- **Encryption:** `sslmode` means different things to the two clients. The Prisma CLI does not know `verify-full`; it then accepts any certificate and even an unencrypted connection. The setup script therefore translates the owner's URL, and both clients verify the certificate. This was tested with a trusted and an untrusted certificate. Do not run `prisma migrate deploy` directly against production.

## Writing a migration

The old version keeps running while a migration is applied, and must run on the new schema again after a rollback. So **every migration must work with the previous release**:

| Safe in one release | Needs two or more |
| --- | --- |
| New table, nullable column, column with a default | Removing or renaming a column or table |
| New index, for large tables with `CONCURRENTLY` | Making a column required |
| New function or policy | Changing a type or the meaning of a value |

For the second group: add the new form, release code that writes both, copy old rows, release code that uses only the new form, and remove the old form in a later release. That last step is destructive and needs a written plan and a fresh backup.

- `CREATE INDEX CONCURRENTLY` must be the only statement in its file, because it cannot run in a transaction.
- Start with `SET lock_timeout = '5s';` when changing a busy table, so that a blocked migration fails instead of blocking everyone.
- Never edit a migration that has been applied.

## Compatibility at startup

The API and the worker compare the migrations in their image with those in the database.

| Database | Result |
| --- | --- |
| Same as the code | Starts |
| Newer than the code | Starts. This is the state after a rollback. |
| Lacks a migration, or one failed | Exits and names it |

## If a migration fails

The release stops and the old version keeps running. PostgreSQL usually undoes the failed file, but Prisma records the failure and refuses further migrations until it is resolved.

1. Read the error in the Jenkins log, and check what the file left behind.
2. If nothing remains, mark it as rolled back, correct it and release again:
   ```bash
   docker run --rm -e MIGRATION_DATABASE_URL <prefix>-migrate:<version> \
     node_modules/.bin/prisma migrate resolve --rolled-back <name>
   ```
   Give the URL here with `sslmode=require&sslaccept=strict`, because this command does not go through the setup script.
3. If parts remain, repair them by hand first.

## Backup and recovery

**Neon** can restore to an earlier moment: up to 6 hours on the free plan and 7 days on Launch. Before a destructive migration, also create a snapshot or a branch.

**Own copies**, for any PostgreSQL. Use the owner and the direct host, because the restricted user sees no rows:

```bash
pg_dump --format=custom --no-owner --file=relayops.dump "$MIGRATION_DATABASE_URL"
```

On the single host:

```bash
docker compose -f docker-compose.production.yml --env-file .env.production \
  exec -T postgres pg_dump -U relayops --format=custom --no-owner relayops > relayops.dump
```

Restore into a **new, empty** database, never over the damaged one. Run `migrate` against it afterwards, which also creates the restricted user if it is missing:

```bash
createdb relayops_restored
psql -d relayops_restored -c 'CREATE ROLE relayops_app NOLOGIN'   # only on a new server
pg_restore --no-owner --exit-on-error --dbname=relayops_restored relayops.dump
```

- A dump contains customer data. The credentials inside are encrypted, and useless without `ENCRYPTION_KEYS`. **Keep the keys in another place than the dump.**
- Redis needs no backup. PostgreSQL holds every job, and workers publish what is missing.
- A backup counts only after a test restore.
