import asyncio
import datetime
import io
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

# Isolate database and uploads into a temporary directory before importing app
if not os.environ.get("DATA_DIR"):
    _tmp_dir = tempfile.mkdtemp(prefix="autotracker_sec_test_")
    os.environ["DATA_DIR"] = _tmp_dir
os.environ.setdefault("UPLOAD_DIR", os.path.join(os.environ["DATA_DIR"], "uploads"))
os.environ.setdefault("PRIVATE_DOCS_DIR", os.path.join(os.environ["DATA_DIR"], "private_docs"))

sys.path.insert(0, str(Path(__file__).resolve().parent))

from httpx import AsyncClient, ASGITransport
from sqlalchemy import select
from starlette.requests import Request

from app.main import app
from app.db.session import init_db, AsyncSessionLocal
from app.models.user import User
from app.models.password_reset import PasswordReset
from app.core.security import create_access_token
from app.core.rate_limiter import get_client_ip
from app.core.config import settings
from app.services.telegram_service import TelegramService


async def _run_all_security_checks():
    await init_db()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # ------------------------------------------------------------------
        # A-10: Health version matches frontend/package.json version
        # ------------------------------------------------------------------
        res = await ac.get("/health")
        assert res.status_code == 200
        assert res.json()["version"] == settings.VERSION

        # ------------------------------------------------------------------
        # A-01: Path traversal blocked in static file serving
        # ------------------------------------------------------------------
        for bad_path in (
            "/%2e%2e/%2e%2e/README.md",
            "/..%2f..%2fREADME.md",
            "/%2e%2e/app/main.py",
            "/assets/%2e%2e/%2e%2e/README.md",
            "/assets/nonexistent-deadbeef.js",
            "/assets/nonexistent-deadbeef.css",
            "/nonexistent-file.txt",
        ):
            r = await ac.get(bad_path)
            assert r.status_code == 404, f"Expected 404 for {bad_path}, got {r.status_code}"

        # ------------------------------------------------------------------
        # A-03: OCR endpoint completely removed (no anonymous uploads)
        # ------------------------------------------------------------------
        fake_img = io.BytesIO(b"\xff\xd8\xff\xe0" + b"\x00" * 32)
        r_get = await ac.get("/api/v1/ocr/scan")
        assert r_get.status_code == 404, f"Expected 404 for GET removed OCR route, got {r_get.status_code}"
        r = await ac.post(
            "/api/v1/ocr/scan",
            files={"file": ("receipt.jpg", fake_img, "image/jpeg")},
        )
        assert r.status_code in (404, 405), f"Expected 404/405 for removed OCR route, got {r.status_code}"
        upload_dir = Path(settings.UPLOAD_DIR)
        assert not list(upload_dir.glob("ocr_*")), "OCR upload must not persist files"

        # ------------------------------------------------------------------
        # A-02: Setup admin + regular user + block purely numeric username
        # ------------------------------------------------------------------
        r_admin = await ac.post(
            "/api/v1/auth/register",
            json={"username": "admin1", "password": "strongpassword1", "full_name": "Admin"},
        )
        assert r_admin.status_code in (201, 400)
        if r_admin.status_code == 400:
            r_admin = await ac.post(
                "/api/v1/auth/login",
                json={"username": "admin1", "password": "strongpassword1"},
            )
            assert r_admin.status_code == 200

        # Numeric-only username must be rejected
        r_num = await ac.post(
            "/api/v1/auth/register",
            json={"username": "001", "password": "password123"},
        )
        assert r_num.status_code == 400, f"Purely numeric username should be rejected, got {r_num.status_code}"

        # Register normal user
        r_user = await ac.post(
            "/api/v1/auth/register",
            json={"username": "tester_sec", "password": "oldpassword123"},
        )
        if r_user.status_code == 400:
            r_user = await ac.post(
                "/api/v1/auth/login",
                json={"username": "tester_sec", "password": "oldpassword123"},
            )
        assert r_user.status_code in (200, 201)
        user_data = r_user.json()["user"]
        old_token = r_user.json()["access_token"]
        tester_id = user_data["id"]

        # Non-numeric JWT sub must yield 401 (never 500)
        bad_sub_token = create_access_token({"sub": "tester_sec", "role": "user"})
        r_bad_sub = await ac.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {bad_sub_token}"})
        assert r_bad_sub.status_code == 401, f"Expected 401 for non-numeric sub, got {r_bad_sub.status_code}"

        # Link Telegram chat_id for tester_sec to test forgot/reset password
        async with AsyncSessionLocal() as session:
            db_user = await session.scalar(select(User).where(User.id == tester_id))
            assert db_user is not None
            db_user.telegram_chat_id = "123456789"
            await session.commit()

        # ------------------------------------------------------------------
        # A-12: forgot-password does not leak user existence or Telegram link
        # ------------------------------------------------------------------
        r_missing = await ac.post("/api/v1/auth/forgot-password", json={"identifier": "does_not_exist_xyz"})
        assert r_missing.status_code == 200
        # User without Telegram must receive the exact same response
        r_no_tg = await ac.post("/api/v1/auth/forgot-password", json={"identifier": "admin1"})
        assert r_no_tg.status_code == 200
        assert r_no_tg.json() == r_missing.json()

        # ------------------------------------------------------------------
        # A-04: forgot-password handles unreachable Telegram gracefully (503, no NameError)
        # ------------------------------------------------------------------
        with patch.object(TelegramService, "send_message", new=AsyncMock(return_value=False)):
            r_fail = await ac.post("/api/v1/auth/forgot-password", json={"identifier": "tester_sec"})
            assert r_fail.status_code == 503, f"Expected 503 when Telegram send returns False, got {r_fail.status_code}"

        # ------------------------------------------------------------------
        # A-02 + A-13: reset-password issues valid sub=str(user.id) and revokes old token
        # ------------------------------------------------------------------
        with patch.object(TelegramService, "send_message", new=AsyncMock(return_value=True)):
            r_ok = await ac.post("/api/v1/auth/forgot-password", json={"identifier": "tester_sec"})
            assert r_ok.status_code == 200
            assert r_ok.json() == r_missing.json()

            async with AsyncSessionLocal() as session:
                reset_rec = (
                    await session.execute(
                        select(PasswordReset)
                        .where(PasswordReset.user_id == tester_id, PasswordReset.is_used == False)
                        .order_by(PasswordReset.created_at.desc())
                    )
                ).scalars().first()
                assert reset_rec is not None
                otp_code = reset_rec.code

            r_reset = await ac.post(
                "/api/v1/auth/reset-password",
                json={
                    "identifier": "tester_sec",
                    "code": otp_code,
                    "new_password": "newpassword123",
                },
            )
            assert r_reset.status_code == 200, r_reset.text
            new_token = r_reset.json()["access_token"]

        # New token must authenticate as tester_sec (not 500 and not admin1!)
        r_me_new = await ac.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new_token}"})
        assert r_me_new.status_code == 200
        assert r_me_new.json()["id"] == tester_id
        assert r_me_new.json()["username"] == "tester_sec"

        # Old token must be revoked after password reset
        r_me_old = await ac.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_token}"})
        assert r_me_old.status_code == 401, "Old token should be revoked after reset-password"

        # ------------------------------------------------------------------
        # A-13: change-password rotates token and revokes previous token
        # ------------------------------------------------------------------
        r_chg = await ac.post(
            "/api/v1/auth/change-password",
            headers={"Authorization": f"Bearer {new_token}"},
            json={"old_password": "newpassword123", "new_password": "changedpassword123"},
        )
        assert r_chg.status_code == 200
        rotated_token = r_chg.json()["access_token"]
        assert rotated_token

        r_prev = await ac.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new_token}"})
        assert r_prev.status_code == 401, "Previous token should be revoked after change-password"
        r_rot = await ac.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {rotated_token}"})
        assert r_rot.status_code == 200

        # ------------------------------------------------------------------
        # A-06: X-Forwarded-For is ignored unless client is a trusted proxy
        # ------------------------------------------------------------------
        scope = {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [(b"x-forwarded-for", b"1.2.3.4")],
            "client": ("10.20.30.40", 54321),
        }
        req = Request(scope)
        assert get_client_ip(req) == "10.20.30.40"

        # ------------------------------------------------------------------
        # A-05: Private document attachments (owner-only, outside /uploads)
        # ------------------------------------------------------------------
        r_admin_login = await ac.post(
            "/api/v1/auth/login",
            json={"username": "admin1", "password": "strongpassword1"},
        )
        admin_token = r_admin_login.json()["access_token"]

        # Create a public vehicle owned by tester_sec
        r_veh = await ac.post(
            "/api/v1/vehicles",
            headers={"Authorization": f"Bearer {rotated_token}"},
            json={"make": "Test", "model": "DocCar", "is_public": True},
        )
        assert r_veh.status_code == 201, r_veh.text
        doc_veh_id = r_veh.json()["id"]

        r_doc = await ac.post(
            f"/api/v1/documents?vehicle_id={doc_veh_id}",
            headers={"Authorization": f"Bearer {rotated_token}"},
            json={"title": "ОСАГО", "doc_type": "insurance"},
        )
        assert r_doc.status_code == 201, r_doc.text
        doc_id = r_doc.json()["id"]

        # Upload a valid PDF attachment
        pdf_bytes = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
        r_up = await ac.post(
            f"/api/v1/documents/{doc_id}/attachments",
            headers={"Authorization": f"Bearer {rotated_token}"},
            files={"file": ("osago_2026.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        )
        assert r_up.status_code == 201, r_up.text
        att_id = r_up.json()["id"]

        # Invalid extension must be rejected
        r_bad_ext = await ac.post(
            f"/api/v1/documents/{doc_id}/attachments",
            headers={"Authorization": f"Bearer {rotated_token}"},
            files={"file": ("evil.html", io.BytesIO(b"<script>1</script>"), "text/html")},
        )
        assert r_bad_ext.status_code == 400

        # Public anonymous viewer sees document metadata WITHOUT private attachments
        r_pub_docs = await ac.get(f"/api/v1/documents?vehicle_id={doc_veh_id}")
        assert r_pub_docs.status_code == 200
        assert r_pub_docs.json()[0]["attachments"] == []

        # Anonymous download MUST fail with 401
        r_anon_dl = await ac.get(f"/api/v1/documents/{doc_id}/attachments/{att_id}/file")
        assert r_anon_dl.status_code == 401

        # Owner download succeeds with nosniff + private cache header
        r_own_dl = await ac.get(
            f"/api/v1/documents/{doc_id}/attachments/{att_id}/file",
            headers={"Authorization": f"Bearer {rotated_token}"},
        )
        assert r_own_dl.status_code == 200
        assert r_own_dl.headers.get("x-content-type-options") == "nosniff"
        assert "private" in (r_own_dl.headers.get("cache-control") or "")
        assert r_own_dl.content == pdf_bytes

        # File must NOT be placed in public /uploads
        assert not list(upload_dir.glob("doc_*"))

        # Another non-admin user cannot download or delete
        r_other = await ac.post(
            "/api/v1/auth/register",
            json={"username": "stranger_sec", "password": "strangerpassword1"},
        )
        stranger_token = r_other.json()["access_token"]
        r_stranger_dl = await ac.get(
            f"/api/v1/documents/{doc_id}/attachments/{att_id}/file",
            headers={"Authorization": f"Bearer {stranger_token}"},
        )
        assert r_stranger_dl.status_code == 403

        # Admin can read
        r_adm_dl = await ac.get(
            f"/api/v1/documents/{doc_id}/attachments/{att_id}/file",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert r_adm_dl.status_code == 200

        # Owner deletes attachment cleanly
        r_del_att = await ac.delete(
            f"/api/v1/documents/{doc_id}/attachments/{att_id}",
            headers={"Authorization": f"Bearer {rotated_token}"},
        )
        assert r_del_att.status_code == 204


def test_security_audit():
    asyncio.run(_run_all_security_checks())


if __name__ == "__main__":
    test_security_audit()
    print("ALL SECURITY AUDIT TESTS PASSED SUCCESSFULLY!")
