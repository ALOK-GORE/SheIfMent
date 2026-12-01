"""scope inventory records to individual users

Revision ID: c7d8e9f0a1b2
Revises: b5c6d7e8f901
Create Date: 2026-12-01
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "c7d8e9f0a1b2"
down_revision: Union[str, Sequence[str], None] = "b5c6d7e8f901"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Add nullable user_id columns first so existing rows can be handled safely.
    op.add_column("categories", sa.Column("user_id", sa.Integer(), nullable=True))
    op.add_column("tags", sa.Column("user_id", sa.Integer(), nullable=True))
    op.add_column("product", sa.Column("user_id", sa.Integer(), nullable=True))

    # 2. Remove legacy unowned / pre-seeded global rows so no pre-recorded stock leaks
    #    into user accounts and NOT NULL constraints apply cleanly on existing databases.
    op.execute(
        "DELETE FROM product_tags WHERE product_id IN (SELECT id FROM product WHERE user_id IS NULL) "
        "OR tag_id IN (SELECT id FROM tags WHERE user_id IS NULL)"
    )
    op.execute("DELETE FROM product WHERE user_id IS NULL")
    op.execute("DELETE FROM categories WHERE user_id IS NULL")
    op.execute("DELETE FROM tags WHERE user_id IS NULL")

    # 3. Enforce NOT NULL, foreign keys, and indexes on user_id.
    op.alter_column("categories", "user_id", existing_type=sa.Integer(), nullable=False)
    op.alter_column("tags", "user_id", existing_type=sa.Integer(), nullable=False)
    op.alter_column("product", "user_id", existing_type=sa.Integer(), nullable=False)

    op.create_foreign_key(
        "fk_categories_user", "categories", "users", ["user_id"], ["id"], ondelete="CASCADE"
    )
    op.create_foreign_key(
        "fk_tags_user", "tags", "users", ["user_id"], ["id"], ondelete="CASCADE"
    )
    op.create_foreign_key(
        "fk_product_user", "product", "users", ["user_id"], ["id"], ondelete="CASCADE"
    )

    op.create_index("ix_categories_user_id", "categories", ["user_id"], unique=False)
    op.create_index("ix_tags_user_id", "tags", ["user_id"], unique=False)
    op.create_index("ix_product_user_id", "product", ["user_id"], unique=False)

    # 4. Replace global unique name constraints with per-user unique constraints so each
    #    account can define its own category and tag names independently.
    op.drop_constraint("uq_categories_name", "categories", type_="unique")
    op.drop_constraint("uq_tags_name", "tags", type_="unique")
    op.create_unique_constraint("uq_categories_user_name", "categories", ["user_id", "name"])
    op.create_unique_constraint("uq_tags_user_name", "tags", ["user_id", "name"])


def downgrade() -> None:
    op.drop_constraint("uq_tags_user_name", "tags", type_="unique")
    op.drop_constraint("uq_categories_user_name", "categories", type_="unique")
    op.create_unique_constraint("uq_tags_name", "tags", ["name"])
    op.create_unique_constraint("uq_categories_name", "categories", ["name"])

    op.drop_index("ix_product_user_id", table_name="product")
    op.drop_index("ix_tags_user_id", table_name="tags")
    op.drop_index("ix_categories_user_id", table_name="categories")

    op.drop_constraint("fk_product_user", "product", type_="foreignkey")
    op.drop_constraint("fk_tags_user", "tags", type_="foreignkey")
    op.drop_constraint("fk_categories_user", "categories", type_="foreignkey")

    op.drop_column("product", "user_id")
    op.drop_column("tags", "user_id")
    op.drop_column("categories", "user_id")
