"""Idempotent seed script for SheIfMent (Neon or local PostgreSQL).

Usage (inside your activated Python virtual environment, after Alembic migrations):
    python seed.py
"""

from sqlalchemy import select

from app.database import SessionLocal, get_engine
from app.models import Category, Product, Tag

SAMPLE_CATEGORIES = [
    "Audio",
    "Peripherals",
    "Storage",
    "Lighting",
]

SAMPLE_TAGS = [
    "wireless",
    "usb-c",
    "bestseller",
    "compact",
    "ergonomic",
    "low-stock",
]

SAMPLE_PRODUCTS = [
    {
        "name": "Studio Monitor Pair",
        "description": "5-inch active near-field reference monitors for desk mixing.",
        "price": 299.00,
        "quantity": 14,
        "category": "Audio",
        "tags": ["bestseller"],
    },
    {
        "name": "USB-C Condenser Mic",
        "description": "Cardioid broadcast microphone with hardware mute switch.",
        "price": 129.50,
        "quantity": 22,
        "category": "Audio",
        "tags": ["usb-c", "bestseller"],
    },
    {
        "name": "Closed-Back Headphones",
        "description": "Low-impedance tracking headphones with replaceable ear pads.",
        "price": 149.00,
        "quantity": 4,
        "category": "Audio",
        "tags": ["low-stock"],
    },
    {
        "name": "Mechanical Keyboard 75%",
        "description": "Hot-swappable aluminum tactile keyboard with dual-mode wireless.",
        "price": 165.00,
        "quantity": 18,
        "category": "Peripherals",
        "tags": ["wireless", "usb-c", "compact"],
    },
    {
        "name": "Vertical Ergonomic Mouse",
        "description": "Wireless sculpted mouse designed to reduce wrist pronation.",
        "price": 89.00,
        "quantity": 31,
        "category": "Peripherals",
        "tags": ["wireless", "ergonomic"],
    },
    {
        "name": "Aluminum Laptop Stand",
        "description": "Machined riser with ventilated tray and cable routing channel.",
        "price": 64.00,
        "quantity": 3,
        "category": "Peripherals",
        "tags": ["ergonomic", "low-stock"],
    },
    {
        "name": "NVMe External SSD 2TB",
        "description": "Rugged 10Gbps USB-C portable drive for media and backups.",
        "price": 189.99,
        "quantity": 11,
        "category": "Storage",
        "tags": ["usb-c", "compact", "bestseller"],
    },
    {
        "name": "USB-C Hub 8-in-1",
        "description": "4K HDMI, Gigabit Ethernet, SD reader, and 100W pass-through.",
        "price": 54.00,
        "quantity": 27,
        "category": "Storage",
        "tags": ["usb-c", "compact"],
    },
    {
        "name": "Monitor Light Bar",
        "description": "Asymmetric glare-free desk lamp with wireless dimmer puck.",
        "price": 109.00,
        "quantity": 16,
        "category": "Lighting",
        "tags": ["wireless", "bestseller"],
    },
    {
        "name": "Desk LED Key Light",
        "description": "Bi-color studio fill light with clamp mount for video calls.",
        "price": 139.00,
        "quantity": 5,
        "category": "Lighting",
        "tags": ["compact", "low-stock"],
    },
]


def seed() -> None:
    db = SessionLocal(bind=get_engine())
    try:
        category_map: dict[str, Category] = {}
        created_categories = 0
        for name in SAMPLE_CATEGORIES:
            existing = db.execute(select(Category).where(Category.name == name)).scalar_one_or_none()
            if existing is None:
                existing = Category(name=name)
                db.add(existing)
                db.flush()
                created_categories += 1
            category_map[name] = existing

        tag_map: dict[str, Tag] = {}
        created_tags = 0
        for name in SAMPLE_TAGS:
            existing = db.execute(select(Tag).where(Tag.name == name)).scalar_one_or_none()
            if existing is None:
                existing = Tag(name=name)
                db.add(existing)
                db.flush()
                created_tags += 1
            tag_map[name] = existing

        created_products = 0
        for item in SAMPLE_PRODUCTS:
            existing = db.execute(
                select(Product).where(Product.name == item["name"])
            ).scalar_one_or_none()
            if existing is None:
                product = Product(
                    name=item["name"],
                    description=item["description"],
                    price=item["price"],
                    quantity=item["quantity"],
                    category_id=category_map[item["category"]].id,
                )
                product.tags = [tag_map[t] for t in item["tags"]]
                db.add(product)
                created_products += 1

        db.commit()
        print(
            f"Seed complete: +{created_categories} categories, "
            f"+{created_tags} tags, +{created_products} products."
        )
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    seed()
