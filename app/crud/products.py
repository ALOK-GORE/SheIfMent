from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models.categories_model import Category
from app.models.products_model import Product
from app.models.tags_model import Tag
from app.schemas.products import CreateProduct, UpdateProduct


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def create_product(product_data: CreateProduct, user_id: int, db: Session) -> Product:
    product = Product(**product_data.model_dump(), user_id=user_id)
    db.add(product)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_product(product.id, user_id, db)


def get_all_products(
    db: Session,
    *,
    user_id: int,
    skip: int = 0,
    limit: int = 20,
    category_id: int | None = None,
    max_price: float | None = None,
    search: str | None = None,
) -> list[Product]:
    statement = (
        select(Product)
        .options(selectinload(Product.category), selectinload(Product.tags))
        .where(Product.user_id == user_id)
    )
    if category_id is not None:
        statement = statement.where(Product.category_id == category_id)
    if max_price is not None:
        statement = statement.where(Product.price <= max_price)
    if search:
        cleaned = search.strip()
        if cleaned:
            pattern = f"%{_escape_like(cleaned)}%"
            statement = statement.where(
                or_(
                    Product.name.ilike(pattern, escape="\\"),
                    Product.description.ilike(pattern, escape="\\"),
                    Product.category.has(Category.name.ilike(pattern, escape="\\")),
                    Product.tags.any(Tag.name.ilike(pattern, escape="\\")),
                )
            )
    statement = statement.order_by(Product.id).offset(skip).limit(limit)
    return list(db.scalars(statement).all())


def get_product(product_id: int, user_id: int, db: Session) -> Product | None:
    statement = (
        select(Product)
        .options(selectinload(Product.category), selectinload(Product.tags))
        .where(Product.id == product_id, Product.user_id == user_id)
    )
    return db.scalars(statement).first()


def update_product(
    product_id: int, update_data: UpdateProduct, user_id: int, db: Session
) -> Product | None:
    product = get_product(product_id, user_id, db)
    if product is None:
        return None

    for field, value in update_data.model_dump().items():
        setattr(product, field, value)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_product(product_id, user_id, db)


def delete_product(product_id: int, user_id: int, db: Session) -> Product | None:
    product = get_product(product_id, user_id, db)
    if product is None:
        return None
    product.tags.clear()
    db.flush()
    db.delete(product)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return product


def add_tag_to_product(
    db: Session, product_id: int, tag_id: int, user_id: int
) -> Product | None:
    product = get_product(product_id, user_id, db)
    tag = db.scalars(select(Tag).where(Tag.id == tag_id, Tag.user_id == user_id)).first()
    if product is None or tag is None:
        return None
    if tag not in product.tags:
        product.tags.append(tag)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise
    return get_product(product_id, user_id, db)


def remove_tag_from_product(
    db: Session, product_id: int, tag_id: int, user_id: int
) -> Product | None:
    product = get_product(product_id, user_id, db)
    if product is None:
        return None
    product.tags = [tag for tag in product.tags if tag.id != tag_id]
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_product(product_id, user_id, db)


def get_available_products(db: Session, user_id: int, price: float = 2000, quantity: int = 0):
    statement = select(Product).where(
        Product.user_id == user_id, Product.price > price, Product.quantity > quantity
    )
    return list(db.scalars(statement).all())


def get_products_by_condition(db: Session, user_id: int, price: float = 1000, quantity: int = 20):
    statement = select(Product).where(
        Product.user_id == user_id, (Product.price < price) | (Product.quantity > quantity)
    )
    return list(db.scalars(statement).all())


def get_products_sorted_by_price(db: Session, user_id: int):
    return list(
        db.scalars(
            select(Product)
            .where(Product.user_id == user_id)
            .order_by(Product.price, Product.id)
        ).all()
    )


def get_products_paginated(db: Session, user_id: int, skip: int = 0, limit: int = 10):
    return get_all_products(db, user_id=user_id, skip=skip, limit=limit)


def get_filtered_products(
    db: Session, user_id: int, max_price: float = 5000, skip: int = 0, limit: int = 10
):
    return get_all_products(db, user_id=user_id, skip=skip, limit=limit, max_price=max_price)


def get_products_with_categories(db: Session, user_id: int):
    return list(
        db.scalars(
            select(Product)
            .where(Product.user_id == user_id)
            .options(selectinload(Product.category))
        ).all()
    )


def get_products_with_categories_and_tags(db: Session, user_id: int):
    statement = (
        select(Product)
        .where(Product.user_id == user_id)
        .options(selectinload(Product.category), selectinload(Product.tags))
    )
    return list(db.scalars(statement).all())
