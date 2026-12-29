# Rollback

**The application can be rolled back, the database is not.** Undoing a migration can delete data written since, so no script here does it. This works because every migration must fit the previous release, see [DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md#writing-a-migration).

## What happens automatically

| Failure | Result |
| --- | --- |
| Tests or builds | Nothing is deployed |
| Migration | Release stops, the old version keeps running |
| New worker does not start | Render keeps the old one. The API is not touched. |
| New API does not start | Render keeps the old one. The worker is rolled back. |
| Health checks fail | API, then worker are rolled back |
| Frontend deployment or the final check | **Nothing.** The backend is new and healthy: roll the frontend back by hand |

The build is marked as failed in each case. `ROLLBACK INCOMPLETE` in the log means that a service needs you now.

## By hand on Render

Use this when a problem appears after a successful release.

1. In the dashboard, open *Deploys* of both services and find the last good deploys. Their IDs start with `dep-`.
2. ```bash
   METRICS_TOKEN=… RENDER_API_KEY=… node scripts/deploy/cli.js rollback production \
     --api-deploy dep-… --worker-deploy dep-…
   ```
   It rolls back the API, then the worker, then checks the result. The *Rollback* button in the dashboard does the same without the check.
3. Revert the change on `main`. Otherwise the next release brings the problem back.

Changed variables are not part of a rollback. Set them back separately.

## Frontend

`npx vercel rollback`, or *Instant Rollback* in the dashboard. The Hobby plan can only return to the previous deployment. If both sides must go back, start with the frontend, because it may use new endpoints.

## On the single host

```bash
# in .env.production: IMAGE_TAG=<previous version>
docker compose -f docker-compose.production.yml --env-file .env.production up -d --wait --no-build
```

This needs versioned tags, so set `IMAGE_TAG` to the commit before every build. An old `migrate` image does nothing on a newer database.

## Keeping old images

Render downloads the image again for a rollback, and also when it moves or restarts a service. **An image that was deleted cannot be restored.** Set the registry to keep at least the last 10 versions, and never delete the one that is running. Tags are commit hashes, so each image leads back to its source.

## If data is damaged

A rollback does not repair data. Stop the worker first, so that it does not continue, then restore into a new database: [Backup and recovery](DATABASE_MIGRATIONS.md#backup-and-recovery).
