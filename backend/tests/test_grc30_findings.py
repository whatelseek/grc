"""Regression tests for the GRC-30 findings (evidence access, lock discipline, history).

Each test encodes the expected enterprise-grade behaviour named by the SME on GRC-30.
Against today's code most of them fail: that is the point — they are the oracle the
fixes must satisfy. Oracles are hand-computed from the published catalogue
(18 controls, 153 safeguards, 56 at IG1, 130 at IG1-2) and recorded in the docstrings.
"""

import os
import subprocess
import sys

import pytest
from sqlalchemy import func, select

from app.frameworks import safeguards
from app.models import AssessmentItem, AssessmentItemHistory, Role

CATALOGUE = safeguards()
IG1 = [sid for sid, s in CATALOGUE.items() if s["ig"] == 1]

TEXT = ("text/plain", b"plain evidence text\n")


def _assessment(client, headers, org, target_ig=1):
    response = client.post(
        "/api/assessments",
        json={"client_id": str(org.id), "target_ig": target_ig, "name": "Оценка GRC-30"},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _upload(client, headers, assessment_id, safeguard_id, payload=TEXT):
    content_type, body = payload
    return client.post(
        f"/api/assessments/{assessment_id}/items/{safeguard_id}/evidence",
        files={"file": ("evidence.txt", body, content_type)},
        headers=headers,
    )


def _complete(client, headers, assessment):
    response = client.patch(
        f"/api/assessments/{assessment['id']}", json={"status": "completed"}, headers=headers
    )
    assert response.status_code == 200, response.text
    return response.json()


# --- F1: evidence routes must require an editor role -------------------------


def test_respondent_cannot_upload_evidence(client, make_user, make_client_org, auth):
    """Negative: a respondent assigned to the client must get 403, not 201."""
    org = make_client_org()
    respondent, password = make_user(Role.respondent, clients=[org])
    consultant, _ = make_user(Role.consultant, clients=[org])
    assessment = _assessment(client, auth(consultant), org)

    response = _upload(client, auth(respondent, password), assessment["id"], IG1[0])

    assert response.status_code == 403, response.text


def test_respondent_cannot_delete_evidence(client, make_user, make_client_org, auth):
    org = make_client_org()
    respondent, password = make_user(Role.respondent, clients=[org])
    consultant, _ = make_user(Role.consultant, clients=[org])
    assessment = _assessment(client, auth(consultant), org)
    uploaded = _upload(client, auth(consultant), assessment["id"], IG1[0])
    assert uploaded.status_code == 201, uploaded.text

    response = client.delete(
        f"/api/evidence/{uploaded.json()['id']}", headers=auth(respondent, password)
    )

    assert response.status_code == 403, response.text


def test_rejected_upload_leaves_no_assessment_item(
    client, db, make_user, make_client_org, auth
):
    """The 403 must come before any row creation: attaching evidence is an answer
    and must not silently create a verdict row for a safeguard nobody assessed."""
    org = make_client_org()
    respondent, password = make_user(Role.respondent, clients=[org])
    consultant, _ = make_user(Role.consultant, clients=[org])
    assessment = _assessment(client, auth(consultant), org)

    response = _upload(client, auth(respondent, password), assessment["id"], IG1[0])
    assert response.status_code == 403, response.text

    # The rejected upload must not have created a verdict row, via the API…
    body = client.get(f"/api/assessments/{assessment['id']}", headers=auth(consultant)).json()
    item_ids = {item["safeguard_id"] for item in body["items"]}
    assert IG1[0] not in item_ids
    # …nor in the database.
    count = db.scalar(
        select(func.count())
        .select_from(AssessmentItem)
        .where(
            AssessmentItem.assessment_id == assessment["id"],
            AssessmentItem.safeguard_id == IG1[0],
        )
    )
    assert count == 0, f"rows created by rejected upload: {count}"


# --- F2: completed audits are frozen, and evidence writes history -----------


def test_cannot_delete_evidence_of_completed_assessment(
    client, make_user, make_client_org, auth
):
    org = make_client_org()
    consultant, _ = make_user(Role.consultant, clients=[org])
    headers = auth(consultant)
    assessment = _assessment(client, headers, org)
    uploaded = _upload(client, headers, assessment["id"], IG1[0])
    assert uploaded.status_code == 201, uploaded.text
    _complete(client, headers, assessment)

    response = client.delete(f"/api/evidence/{uploaded.json()['id']}", headers=headers)

    assert response.status_code == 409, response.text
    # The bytes must survive the refused delete too.
    stored = client.get(f"/api/evidence/{uploaded.json()['id']}", headers=headers)
    assert stored.status_code == 200, stored.text


def test_evidence_upload_and_delete_write_history_rows(
    client, make_user, make_client_org, auth
):
    """Every evidence change is part of the audit trail: one history row per action,
    naming the actor. Oracle: the history endpoint must show the uploader's name."""
    org = make_client_org()
    consultant, _ = make_user(Role.consultant, clients=[org])
    headers = auth(consultant)
    assessment = _assessment(client, headers, org)

    uploaded = _upload(client, headers, assessment["id"], IG1[0])
    assert uploaded.status_code == 201, uploaded.text
    history = client.get(f"/api/assessments/{assessment['id']}/history", headers=headers).json()
    assert any(
        row["safeguard_id"] == IG1[0] and row["changed_by"] == consultant.full_name
        for row in history
    ), history

    deleted = client.delete(f"/api/evidence/{uploaded.json()['id']}", headers=headers)
    assert deleted.status_code == 204, deleted.text
    history = client.get(f"/api/assessments/{assessment['id']}/history", headers=headers).json()
    changes = [row for row in history if row["safeguard_id"] == IG1[0]]
    assert len(changes) >= 2, history
    assert all(row["changed_by"] == consultant.full_name for row in changes)


# --- F3: the completed lock cannot be reopened by editing status ------------


def test_cannot_reopen_completed_assessment(client, make_user, make_client_org, auth):
    org = make_client_org()
    consultant, _ = make_user(Role.consultant, clients=[org])
    headers = auth(consultant)
    assessment = _assessment(client, headers, org)
    completed = _complete(client, headers, assessment)
    assert completed["completed_at"] is not None

    response = client.patch(
        f"/api/assessments/{assessment['id']}", json={"status": "in_progress"}, headers=headers
    )

    assert response.status_code in (403, 409), response.text
    body = client.get(f"/api/assessments/{assessment['id']}", headers=headers).json()
    assert body["status"] == "completed"
    assert body["completed_at"] is not None
    # The lock still bites on every write path.
    locked = client.patch(
        f"/api/assessments/{assessment['id']}/items",
        json={"items": [{"safeguard_id": IG1[0], "status": "implemented"}]},
        headers=headers,
    )
    assert locked.status_code == 409, locked.text


def test_target_ig_change_writes_history_and_moves_score_honestly(
    client, make_user, make_client_org, auth
):
    """Oracle: 5 implemented of 56 in-scope IG1 safeguards = 5/56 = 0.0893.
    Widening the target to IG2 adds 74 unmet safeguards: 5/130 = 0.0385.
    The headline score must move only because the scope moved, and the scope
    edit itself must appear in the history — otherwise the change is untraceable."""
    org = make_client_org()
    consultant, _ = make_user(Role.consultant, clients=[org])
    headers = auth(consultant)
    assessment = _assessment(client, headers, org, target_ig=1)
    implemented = IG1[:5]
    body = client.patch(
        f"/api/assessments/{assessment['id']}/items",
        json={"items": [{"safeguard_id": sid, "status": "implemented"} for sid in implemented]},
        headers=headers,
    ).json()
    before = body["result"]["overall"]
    assert before["counted"] == 56
    assert before["implementation"] == round(5 / 56, 4)

    body = client.patch(
        f"/api/assessments/{assessment['id']}", json={"target_ig": 2}, headers=headers
    ).json()
    after = body["result"]["overall"]
    assert after["counted"] == 130
    assert after["implementation"] == round(5 / 130, 4)

    history = client.get(f"/api/assessments/{assessment['id']}/history", headers=headers).json()
    assert any(
        row["field"] == "target_ig" and row["old_value"] == "1" and row["new_value"] == "2"
        for row in history
    ), history


# --- F4: deletion is refused on completed audits; history is append-only ----


def test_cannot_delete_completed_assessment(client, make_user, make_client_org, auth):
    org = make_client_org()
    consultant, _ = make_user(Role.consultant, clients=[org])
    headers = auth(consultant)
    assessment = _assessment(client, headers, org)
    _complete(client, headers, assessment)

    response = client.delete(f"/api/assessments/{assessment['id']}", headers=headers)

    assert response.status_code == 409, response.text
    still = client.get(f"/api/assessments/{assessment['id']}", headers=headers)
    assert still.status_code == 200


def test_history_survives_assessment_deletion(
    client, db, make_user, make_client_org, auth
):
    """Append-only means the trail outlives the record. After a permitted delete of
    an in-progress audit, its AssessmentItemHistory rows must still be queryable."""
    org = make_client_org()
    consultant, _ = make_user(Role.consultant, clients=[org])
    headers = auth(consultant)
    assessment = _assessment(client, headers, org)
    client.patch(
        f"/api/assessments/{assessment['id']}/items",
        json={"items": [{"safeguard_id": IG1[0], "status": "implemented"}]},
        headers=headers,
    )
    assessment_id = assessment["id"]

    deleted = client.delete(f"/api/assessments/{assessment_id}", headers=headers)
    assert deleted.status_code == 204, deleted.text

    remaining = db.scalar(
        select(func.count())
        .select_from(AssessmentItemHistory)
        .where(AssessmentItemHistory.assessment_id == assessment_id)
    )
    assert remaining == 1, f"history rows after delete: {remaining}"


# --- F7: the type allowlist must not trust the client's declared type --------


@pytest.mark.parametrize(
    "body",
    [b"<html><body><script>alert(1)</script></body></html>", b"\x7fELF\x02\x01\x01\x00fake"],
    ids=["html-snippet", "elf-payload"],
)
def test_disallowed_payload_rejected_regardless_of_declared_type(
    client, make_user, make_client_org, auth, body
):
    """An HTML or binary payload sent with Content-Type: text/plain must be refused:
    the allowlist cannot take the uploader's word for what the bytes are."""
    org = make_client_org()
    consultant, _ = make_user(Role.consultant, clients=[org])
    headers = auth(consultant)
    assessment = _assessment(client, headers, org)

    response = _upload(client, headers, assessment["id"], IG1[0], ("text/plain", body))

    assert response.status_code == 415, response.text


# --- F8: API docs are not public (gated until the readiness probe moves) -----


@pytest.mark.skip(
    reason="Blocked on DevOps: backend readiness probe still targets /api/docs "
    "(deploy/charts/grc/templates/backend-deployment.yaml). Assert 401/404 only "
    "after the probe moves to /api/health."
)
@pytest.mark.parametrize("path", ["/api/openapi.json", "/api/docs"])
def test_api_docs_not_public(client, path):
    """Anonymous access to the API schema must be refused once the probe no longer
    needs the docs endpoint."""
    response = client.get(path)
    assert response.status_code in (401, 404), response.status_code


# --- F9: a missing or default JWT secret must fail startup -------------------


@pytest.mark.parametrize("secret", ["", "change-me-in-production"], ids=["empty", "default"])
def test_app_refuses_to_boot_with_weak_jwt_secret(tmp_path, secret):
    """The token-signing key is the root of session trust: an empty or factory-default
    secret must abort startup, not serve tokens. Oracle: process exit code != 0."""
    env = dict(os.environ)
    env["JWT_SECRET"] = secret
    env["DATABASE_URL"] = "postgresql+psycopg://bia:bia@localhost:5432/bia_test"
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "from fastapi.testclient import TestClient; "
            "from app.main import app; "
            "TestClient(app).__enter__()",
        ],
        cwd=os.path.join(os.path.dirname(__file__), ".."),
        env=env,
        capture_output=True,
        timeout=60,
    )
    assert result.returncode != 0, (
        f"app booted with JWT_SECRET={secret!r}: {result.stdout.decode()}"
    )
