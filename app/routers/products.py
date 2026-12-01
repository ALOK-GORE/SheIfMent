from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crud.categories import get_category as crud_get_category
from app.crud.products import (
    add_tag_to_product as crud_add_tag_to_product,
    create_product as crud_create_product,
    delete_product as crud_delete_product,
    get_all_products as crud_get_all_products,
    get_product as crud_get_product,
    remove_tag_from_product as crud_remove_tag_from_product,
    update_product as crud_update_product,
)
from app.crud.tags import get_tag as crud_get_tag
from app.database import get_db
from app.dependencies import get_current_user
from app.models.users_model import User
from app.schemas.products import CreateProduct, ProductResponse, UpdateProduct

router = APIRouter(prefix="/products", tags=["Products"])


@router.post("", response_model=ProductResponse, status_code=status.HTTP_201_CREATED)
def create_product(
    product_data: CreateProduct,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if crud_get_category(product_data.category_id, current_user.id, db) is None:
        raise HTTPException(status_code=404, detail="Category not found")
    try:
        return crud_create_product(product_data, current_user.id, db)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Product conflicts with a database constraint") from exc


@router.get("", response_model=list[ProductResponse])
def get_all_products(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    category_id: int | None = Query(default=None, gt=0),
    max_price: float | None = Query(default=None, gt=0),
    search: str | None = Query(default=None, max_length=60),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return crud_get_all_products(
        db,
        user_id=current_user.id,
        skip=skip,
        limit=limit,
        category_id=category_id,
        max_price=max_price,
        search=search,
    )


@router.get("/{product_id}", response_model=ProductResponse)
def get_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    product = crud_get_product(product_id, current_user.id, db)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


@router.put("/{product_id}", response_model=ProductResponse)
def update_product(
    product_id: int,
    update_data: UpdateProduct,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if crud_get_category(update_data.category_id, current_user.id, db) is None:
        raise HTTPException(status_code=404, detail="Category not found")
    try:
        product = crud_update_product(product_id, update_data, current_user.id, db)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Product conflicts with a database constraint") from exc
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    product = crud_delete_product(product_id, current_user.id, db)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{product_id}/tags/{tag_id}", response_model=ProductResponse)
def add_tag_product(
    product_id: int,
    tag_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if crud_get_tag(tag_id, current_user.id, db) is None:
        raise HTTPException(status_code=404, detail="Tag not found")
    product = crud_add_tag_to_product(db, product_id, tag_id, current_user.id)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


@router.delete("/{product_id}/tags/{tag_id}", response_model=ProductResponse)
def remove_tag_product(
    product_id: int,
    tag_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    product = crud_remove_tag_from_product(db, product_id, tag_id, current_user.id)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product
