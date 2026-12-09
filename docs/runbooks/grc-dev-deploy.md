# grc-dev deploy runbook

**Owner:** DevOps. No other agent deploys. There is no separate CI runner that applies to the cluster.

**Identity:** Paperclip pod service account `system:serviceaccount:ai-platform:default` via `/paperclip/.kube/config`. Helm binary: `/paperclip/bin/helm` (3.17.4). Namespace: `grc-dev`.

**Release name:** `grc`  
**Chart:** `deploy/charts/grc`

## Mandatory after every merge

Every merge into `claude/confident-hypatia-tjsqqv` must produce a verified DevOps rollout to `grc-dev` of that exact commit.

1. GitHub workflow `Publish images and flag grc-dev deploy` builds and pushes `ghcr.io/whatelseek/grc-backend` and `ghcr.io/whatelseek/grc-web` tagged with the short SHA, records digests, and opens a GitHub Deployment for environment `grc-dev` in state `queued`.
2. DevOps runs the Helm upgrade below with those digests (immutable references) and `imagePullSecrets: [{name: ghcr-pull}]` while packages are private.
3. DevOps marks the GitHub Deployment `success` (or `failure`) and records the deploy on the tracking Paperclip issue (commit, digests, Helm revision, smoke result).
4. A missed or failed rollout stays visible on the GitHub Deployment and on the Paperclip issue; DevOps owns the retry. Retries are safe: same chart, same digest values, `helm upgrade --install`.

Branch protection and required PR approvals are unchanged. This runbook does not bypass them.

## GHCR pull secret

Packages are private until made public. Cluster pull uses Secret `ghcr-pull` (`kubernetes.io/dockerconfigjson` for `ghcr.io`). Recreate it only with a credential that can read the packages; never paste the token into an issue comment or chart values.

## Database gate (do not skip)

`db` runs `postgres:16-alpine` on an `emptyDir` with **no PVC**. Helm must **not** manage `db` or `Service/db`. Any change that can restart or replace the database pod is a High data-loss risk and needs SME/CTO acceptance plus a proven restore before proceeding.

`Secret/grc-secrets` is referenced by name and is not owned by the chart.

## Render and compare before apply

```bash
export KUBECONFIG=/paperclip/.kube/config
CHART=deploy/charts/grc
REL=grc
NS=grc-dev
COMMIT=<full-or-short-sha>
BACKEND_DIGEST=sha256:...
WEB_DIGEST=sha256:...

/paperclip/bin/helm template "$REL" "$CHART" -n "$NS" \
  --set backend.image.tag="$COMMIT" \
  --set backend.image.digest="$BACKEND_DIGEST" \
  --set web.image.tag="$COMMIT" \
  --set web.image.digest="$WEB_DIGEST" \
  > /tmp/grc-render.yaml

# Diff against live objects (names must stay: backend, web, Services including grc-web-lb, Ingress grc)
```

## First install (adopt live app objects)

Live objects were applied as plain manifests. First install must adopt them without renaming:

```bash
/paperclip/bin/helm upgrade --install "$REL" "$CHART" -n "$NS" \
  --take-ownership \
  --set backend.image.tag="$COMMIT" \
  --set backend.image.digest="$BACKEND_DIGEST" \
  --set web.image.tag="$COMMIT" \
  --set web.image.digest="$WEB_DIGEST" \
  --set-json 'imagePullSecrets=[{"name":"ghcr-pull"}]' \
  --wait --timeout 10m
```

`--take-ownership` is required once so Helm adopts existing `backend`, `web`, Services, and Ingress without recreating them under new names.

## Prior recoverable app version (2026-12-09 pre-Helm)

- backend: `docker.io/library/grc-backend:6530b63` (`imagePullPolicy: Never`)
- web: `ttl.sh/vexa-grc-web:24h`
- Rollback after Helm adoption: `helm rollback grc <revision> -n grc-dev` (preferred) or re-apply prior image digests via `helm upgrade` with the recorded digests.

## Rollback

```bash
/paperclip/bin/helm history "$REL" -n "$NS"
/paperclip/bin/helm rollback "$REL" <revision> -n "$NS" --wait
```

Record the prior revision and image digests before every upgrade. Schema: app `init`/Alembic must remain compatible with the live database; do not apply DB schema changes that require a DB pod replacement without the data gate above.

## Smoke

From the Paperclip host:

- `http://backend.grc-dev.svc.cluster.local:8000/api/docs` → 200
- `http://web.grc-dev.svc.cluster.local/` → 200
- LoadBalancer / Ingress hosts still serve the UI

Confirm `db` pod was **not** restarted by the release (`kubectl get pods -n grc-dev -l app=grc-db`).

## Deploy record (required on the issue)

- Commit SHA
- Backend and web image references **with digests**
- Helm release name + revision + chart version
- `helm list -n grc-dev` output
- Smoke results and DB non-disturbance check
- GitHub Deployment id / URL
