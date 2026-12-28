# Render preparation

The optional [Blueprint](../render.yaml) describes a backend-only Python web service on a free plan with automatic deploys off. It creates no database definition. Nothing has been provisioned. Confirm hosting access, region, resource limits, database lifetime and backups before use.

## Release commands

Use `backend/` as the service root and `PYTHON_VERSION=3.11.16`. See [Render Python versions](https://render.com/docs/python-version) and [deployment phases](https://render.com/docs/deploys).

|Stage|Command or value|
|---|---|
|Build|`bash build.sh` installs `requirements.txt`, checks dependencies and deployment settings, then runs `python manage.py collectstatic --noinput`. WhiteNoise serves the generated manifest and compressed files.|
|Migration|Inspect `python manage.py migrate --plan` and run `python manage.py migrate --noinput` once from the reviewed release, then `python manage.py migrate --check`.|
|Start|`gunicorn config.wsgi:application --bind 0.0.0.0:$PORT`|
|Health|`/api/v1/health` must return HTTP 200 and `data.ok=true`. A DB failure must return 503.|

The free web service has no pre-deploy command. Run the migration from an authorized release environment with secure PostgreSQL access before routing traffic. On a plan with a pre-deploy step that step can run the same migration. Avoid a migration per worker. Health checks connectivity only. Verify applied migrations separately.

## Environment

- Supply `DATABASE_URL` for an existing PostgreSQL database, preferably in the same region. Use the provider's TLS requirements, percent-encode reserved characters in credentials and restrict network access. A local socket URL is specific to development. The migration role needs schema privileges.
- Supply independent high-entropy `SECRET_KEY` and `HANDOVER_SECRET` of at least 50 characters in the service secret manager. Keep them stable across workers. Never copy local demo secrets into a deployment.
- Use `DEBUG=false`, comma-separated explicit `ALLOWED_HOSTS` including the [health probe host](https://render.com/docs/health-checks), and full HTTPS origins in `CSRF_TRUSTED_ORIGINS`. Verify the edge strips and sets `X-Forwarded-Proto` before enabling the blueprint's `TRUST_PROXY_HTTPS=true`. Only the public readiness path bypasses Django redirects behind that proxy. Verify the public edge redirects HTTP.
- Use a dedicated HTTPS hostname. Default production HSTS lasts one hour and covers subdomains. Django flags `security.W021` because preload is off. Only set `HSTS_PRELOAD=true` after confirming long-term HTTPS across subdomains. This opts into a one-year header and the preload directive. It does not register the site.
- The blueprint starts with `DEMO_MODE=false`. For an authorized demo, enable it and set the four `DEMO_*_PASSWORD` variables named in [the template](.env.example) to independent random passwords of at least 16 characters. Run `python manage.py seed_demo` once against the intended database. The command only creates missing students. Existing password changes require a private `python manage.py changepassword <username>` session. Set up staff separately with interactive `python manage.py createsuperuser`.

## Release verification

Recheck `python manage.py check --deploy`, the exact host and scheme, two independent logins, secure cookies, logout revocation, admin assets, health failure handling and login throttling behind the real proxy. Keep docs disabled publicly. Confirm the previous release is compatible with migrations before rolling back. Use synthetic data only. No frontend build, scheduled expiry command or comms endpoints are part of Phase 1.
