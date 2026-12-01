from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.tags_model import Tag
from app.schemas.tags_schema import CreateTag, UpdateTag


def create_tag(tag_data: CreateTag, user_id: int, db: Session) -> Tag:
    tag = Tag(name=tag_data.name, user_id=user_id)
    db.add(tag)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_tag(tag.id, user_id, db)


def get_all_tags(user_id: int, db: Session) -> list[Tag]:
    statement = (
        select(Tag)
        .options(selectinload(Tag.products))
        .where(Tag.user_id == user_id)
        .order_by(Tag.id)
    )
    return list(db.scalars(statement).all())


def get_tag(tag_id: int, user_id: int, db: Session) -> Tag | None:
    statement = (
        select(Tag)
        .options(selectinload(Tag.products))
        .where(Tag.id == tag_id, Tag.user_id == user_id)
    )
    return db.scalars(statement).first()


def update_tag(tag_id: int, updated_data: UpdateTag, user_id: int, db: Session) -> Tag | None:
    tag = get_tag(tag_id, user_id, db)
    if tag is None:
        return None
    tag.name = updated_data.name
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_tag(tag_id, user_id, db)


def delete_tag(tag_id: int, user_id: int, db: Session) -> Tag | None:
    tag = get_tag(tag_id, user_id, db)
    if tag is None:
        return None
    tag.products.clear()
    db.flush()
    db.delete(tag)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return tag
