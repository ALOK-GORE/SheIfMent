import os
from functools import lru_cache

from dotenv import load_dotenv
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv()

def normalize_database_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise ValueError("DATABASE_URL is missing. Set it in your environment or .env file.")

DATABASE_URL = normalize_database_url(DATABASE_URL)

Base = declarative_base()
SessionLocal = sessionmaker(autoflush=False, autocommit=False)


@lru_cache(maxsize=1)
def get_engine():
    """Create the database engine only when a real connection is needed."""
    options: dict = {"pool_pre_ping": True}
    if DATABASE_URL.startswith("sqlite"):
        options["connect_args"] = {"check_same_thread": False}
    else:
        options["pool_recycle"] = 240
    return create_engine(DATABASE_URL, **options)


def bootstrap_database() -> None:
    """Ensure tables and per-user inventory columns exist on startup (idempotent)."""
    if DATABASE_URL == "sqlite://":
        return

    engine = get_engine()
    Base.metadata.create_all(bind=engine)

    if engine.dialect.name != "postgresql":
        return

    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if not {"users", "categories", "tags", "product"}.issubset(tables):
        return

    cat_cols = {col["name"] for col in inspector.get_columns("categories")}
    tag_cols = {col["name"] for col in inspector.get_columns("tags")}
    prod_cols = {col["name"] for col in inspector.get_columns("product")}

    if {"user_id"}.issubset(cat_cols) and {"user_id"}.issubset(tag_cols) and {"user_id"}.issubset(prod_cols):
        return

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE categories ADD COLUMN IF NOT EXISTS user_id INTEGER"))
        conn.execute(text("ALTER TABLE tags ADD COLUMN IF NOT EXISTS user_id INTEGER"))
        conn.execute(text("ALTER TABLE product ADD COLUMN IF NOT EXISTS user_id INTEGER"))

        conn.execute(
            text(
                "DELETE FROM product_tags "
                "WHERE product_id IN (SELECT id FROM product WHERE user_id IS NULL) "
                "OR tag_id IN (SELECT id FROM tags WHERE user_id IS NULL)"
            )
        )
        conn.execute(text("DELETE FROM product WHERE user_id IS NULL"))
        conn.execute(text("DELETE FROM categories WHERE user_id IS NULL"))
        conn.execute(text("DELETE FROM tags WHERE user_id IS NULL"))

        conn.execute(text("ALTER TABLE categories ALTER COLUMN user_id SET NOT NULL"))
        conn.execute(text("ALTER TABLE tags ALTER COLUMN user_id SET NOT NULL"))
        conn.execute(text("ALTER TABLE product ALTER COLUMN user_id SET NOT NULL"))

        conn.execute(
            text(
                """
                DO $$
                BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_categories_user') THEN
                        ALTER TABLE categories ADD CONSTRAINT fk_categories_user
                            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
                    END IF;
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_tags_user') THEN
                        ALTER TABLE tags ADD CONSTRAINT fk_tags_user
                            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
                    END IF;
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_product_user') THEN
                        ALTER TABLE product ADD CONSTRAINT fk_product_user
                            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
                    END IF;
                END $$;
                """
            )
        )

        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_categories_user_id ON categories (user_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_tags_user_id ON tags (user_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_product_user_id ON product (user_id)"))

        conn.execute(text("ALTER TABLE categories DROP CONSTRAINT IF EXISTS uq_categories_name"))
        conn.execute(text("ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_key"))
        conn.execute(text("ALTER TABLE tags DROP CONSTRAINT IF EXISTS uq_tags_name"))
        conn.execute(text("ALTER TABLE tags DROP CONSTRAINT IF EXISTS tags_name_key"))

        conn.execute(
            text(
                """
                DO $$
                BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_categories_user_name') THEN
                        ALTER TABLE categories ADD CONSTRAINT uq_categories_user_name UNIQUE (user_id, name);
                    END IF;
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_tags_user_name') THEN
                        ALTER TABLE tags ADD CONSTRAINT uq_tags_user_name UNIQUE (user_id, name);
                    END IF;
                END $$;
                """
            )
        )

        has_alembic = conn.execute(text("SELECT to_regclass('public.alembic_version')")).scalar()
        if has_alembic:
            row_count = conn.execute(text("SELECT COUNT(*) FROM alembic_version")).scalar()
            if row_count == 0:
                conn.execute(text("INSERT INTO alembic_version (version_num) VALUES ('c7d8e9f0a1b2')"))
            else:
                conn.execute(text("UPDATE alembic_version SET version_num = 'c7d8e9f0a1b2'"))


def get_db():
    db = SessionLocal(bind=get_engine())
    try:
        yield db
    finally:
        db.close()
