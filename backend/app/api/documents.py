import datetime
import uuid
import urllib.parse
from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.config import PRIVATE_DOCS_DIR
from app.db.session import get_db
from app.models.user import User, UserRole
from app.models.document import DocumentNote
from app.models.attachment import Attachment
from app.schemas.document import (
    DocumentNoteCreate,
    DocumentNoteUpdate,
    DocumentNoteResponse,
    DocumentAttachmentResponse,
)
from app.core.security import get_current_user, get_optional_current_user
from app.services.auth_helper import verify_vehicle_access
from app.api.uploads import (
    ALLOWED_EXTENSIONS,
    MAX_FILE_SIZE,
    sanitize_and_process_image,
    validate_pdf_content,
)

router = APIRouter(prefix="/documents", tags=["Documents & Notes"])

PRIVATE_DOCS_ROOT = PRIVATE_DOCS_DIR.resolve()


def _safe_private_path(file_path_str: str) -> Optional[Path]:
    """Resolves an attachment path and guarantees it resides inside PRIVATE_DOCS_ROOT."""
    if not file_path_str:
        return None
    try:
        candidate = Path(file_path_str).resolve()
    except (OSError, ValueError):
        return None
    if not candidate.is_relative_to(PRIVATE_DOCS_ROOT):
        return None
    return candidate


def _delete_private_file(file_path_str: str) -> None:
    safe_path = _safe_private_path(file_path_str)
    if safe_path and safe_path.is_file():
        try:
            safe_path.unlink()
        except OSError:
            pass


def _serialize_doc(
    doc: DocumentNote,
    include_private_files: bool,
) -> DocumentNoteResponse:
    now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
    attachments_list = (
        [DocumentAttachmentResponse.model_validate(a) for a in (doc.attachments or [])]
        if include_private_files
        else []
    )
    resp = DocumentNoteResponse(
        id=doc.id,
        vehicle_id=doc.vehicle_id,
        title=doc.title,
        doc_type=doc.doc_type,
        company=doc.company,
        document_number=doc.document_number,
        issue_date=doc.issue_date,
        expiration_date=doc.expiration_date,
        price=doc.price,
        mileage=doc.mileage,
        engine_hours=doc.engine_hours,
        is_active=doc.is_active,
        file_url=doc.file_url if include_private_files else None,
        notes=doc.notes,
        created_at=doc.created_at,
        attachments=attachments_list,
    )
    if doc.expiration_date:
        exp = doc.expiration_date
        if exp.tzinfo is not None:
            exp = exp.astimezone(datetime.timezone.utc).replace(tzinfo=None)
        delta = exp - now
        resp.days_until_expiration = delta.days
        resp.is_expired = delta.days < 0
    return resp


@router.get("", response_model=List[DocumentNoteResponse])
async def get_documents(
    vehicle_id: int = Query(..., description="ID автомобиля"),
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: AsyncSession = Depends(get_db),
):
    vehicle = await verify_vehicle_access(db, vehicle_id, current_user, require_owner=False)
    is_privileged = bool(
        current_user
        and (
            (vehicle.user_id is not None and vehicle.user_id == current_user.id)
            or current_user.role == UserRole.ADMIN
        )
    )

    query = (
        select(DocumentNote)
        .options(selectinload(DocumentNote.attachments))
        .where(DocumentNote.vehicle_id == vehicle_id)
        .order_by(DocumentNote.created_at.desc())
    )
    result = await db.execute(query)
    docs = result.scalars().all()
    return [_serialize_doc(d, include_private_files=is_privileged) for d in docs]


@router.post("", response_model=DocumentNoteResponse, status_code=status.HTTP_201_CREATED)
async def create_document(
    payload: DocumentNoteCreate,
    vehicle_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await verify_vehicle_access(db, vehicle_id, current_user, require_owner=True)

    doc = DocumentNote(**payload.model_dump(), vehicle_id=vehicle_id)
    db.add(doc)
    await db.commit()

    res = await db.execute(
        select(DocumentNote)
        .options(selectinload(DocumentNote.attachments))
        .where(DocumentNote.id == doc.id)
    )
    doc = res.scalar_one()
    return _serialize_doc(doc, include_private_files=True)


@router.put("/{doc_id}", response_model=DocumentNoteResponse)
async def update_document(
    doc_id: int,
    payload: DocumentNoteUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(DocumentNote)
        .options(selectinload(DocumentNote.attachments))
        .where(DocumentNote.id == doc_id)
    )
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Документ не найден")

    await verify_vehicle_access(db, doc.vehicle_id, current_user, require_owner=True)

    update_data = payload.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(doc, key, value)

    await db.commit()
    res = await db.execute(
        select(DocumentNote)
        .options(selectinload(DocumentNote.attachments))
        .where(DocumentNote.id == doc_id)
    )
    doc = res.scalar_one()
    return _serialize_doc(doc, include_private_files=True)


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(
    doc_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(DocumentNote)
        .options(selectinload(DocumentNote.attachments))
        .where(DocumentNote.id == doc_id)
    )
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Документ не найден")

    await verify_vehicle_access(db, doc.vehicle_id, current_user, require_owner=True)
    paths_to_remove = [a.file_path for a in (doc.attachments or []) if a.file_path]
    await db.delete(doc)
    await db.commit()

    for p in paths_to_remove:
        _delete_private_file(p)


@router.get("/{doc_id}/attachments", response_model=List[DocumentAttachmentResponse])
async def list_document_attachments(
    doc_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    doc = await db.scalar(
        select(DocumentNote)
        .options(selectinload(DocumentNote.attachments))
        .where(DocumentNote.id == doc_id)
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Документ не найден")

    await verify_vehicle_access(db, doc.vehicle_id, current_user, require_owner=True)
    return [DocumentAttachmentResponse.model_validate(a) for a in (doc.attachments or [])]


@router.post("/{doc_id}/attachments", response_model=DocumentAttachmentResponse, status_code=status.HTTP_201_CREATED)
async def upload_document_attachment(
    doc_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    doc = await db.scalar(select(DocumentNote).where(DocumentNote.id == doc_id))
    if not doc:
        raise HTTPException(status_code=404, detail="Документ не найден")

    await verify_vehicle_access(db, doc.vehicle_id, current_user, require_owner=True)

    if not file.filename:
        raise HTTPException(status_code=400, detail="Имя файла не указано")

    original_ext = Path(file.filename).suffix.lower()
    if original_ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Недопустимый тип файла '{original_ext}'. Разрешены: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    raw_content = await file.read()
    if len(raw_content) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Превышен максимальный размер файла (максимум 15 МБ)",
        )
    if len(raw_content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Загружаемый файл пуст",
        )

    if original_ext == ".pdf":
        clean_bytes, safe_ext, content_type = validate_pdf_content(raw_content)
    else:
        clean_bytes, safe_ext, content_type = sanitize_and_process_image(raw_content, original_ext)

    PRIVATE_DOCS_ROOT.mkdir(parents=True, exist_ok=True)
    unique_filename = f"doc_{doc.id}_{uuid.uuid4().hex}{safe_ext}"
    destination = (PRIVATE_DOCS_ROOT / unique_filename).resolve()
    if not destination.is_relative_to(PRIVATE_DOCS_ROOT):
        raise HTTPException(status_code=400, detail="Некорректный путь сохранения файла")

    with open(destination, "wb") as f_out:
        f_out.write(clean_bytes)

    clean_display_name = Path(file.filename).name[:250] or unique_filename
    attachment = Attachment(
        vehicle_id=doc.vehicle_id,
        document_id=doc.id,
        file_name=clean_display_name,
        file_path=str(destination),
        file_size=len(clean_bytes),
        content_type=content_type,
    )
    db.add(attachment)
    await db.commit()
    await db.refresh(attachment)
    return DocumentAttachmentResponse.model_validate(attachment)


@router.get("/{doc_id}/attachments/{att_id}/file")
async def download_document_attachment(
    doc_id: int,
    att_id: int,
    download: bool = Query(False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    doc = await db.scalar(select(DocumentNote).where(DocumentNote.id == doc_id))
    if not doc:
        raise HTTPException(status_code=404, detail="Документ не найден")

    await verify_vehicle_access(db, doc.vehicle_id, current_user, require_owner=True)

    attachment = await db.scalar(
        select(Attachment).where(
            Attachment.id == att_id,
            Attachment.document_id == doc_id,
        )
    )
    if not attachment:
        raise HTTPException(status_code=404, detail="Файл не найден")

    safe_path = _safe_private_path(attachment.file_path)
    if not safe_path or not safe_path.is_file():
        raise HTTPException(status_code=404, detail="Файл отсутствует на диске")

    disposition = "attachment" if download else "inline"
    encoded_name = urllib.parse.quote(attachment.file_name)
    return FileResponse(
        safe_path,
        media_type=attachment.content_type or "application/octet-stream",
        headers={
            "Content-Disposition": f"{disposition}; filename*=UTF-8''{encoded_name}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/{doc_id}/attachments/{att_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document_attachment(
    doc_id: int,
    att_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    doc = await db.scalar(select(DocumentNote).where(DocumentNote.id == doc_id))
    if not doc:
        raise HTTPException(status_code=404, detail="Документ не найден")

    await verify_vehicle_access(db, doc.vehicle_id, current_user, require_owner=True)

    attachment = await db.scalar(
        select(Attachment).where(
            Attachment.id == att_id,
            Attachment.document_id == doc_id,
        )
    )
    if not attachment:
        raise HTTPException(status_code=404, detail="Файл не найден")

    file_path = attachment.file_path
    await db.delete(attachment)
    await db.commit()
    _delete_private_file(file_path)
