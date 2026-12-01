"""Idempotent seed script for SheIfMent (Neon or local PostgreSQL).

Usage (inside your activated Python virtual environment, after Alembic migrations):
    python seed.py --ensure-demo
    python seed.py --email someone@example.com
"""

import argparse
from sqlalchemy import select

from app.auth import hash_password
from app.database import SessionLocal, get_engine
from app.models import Category, Product, Tag, User

DEMO_USERNAME = "Demo Reviewer"
DEMO_EMAIL = "demo@sheifment.test"
DEMO_PASSWORD = "Demo@1234"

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
        "name": "Desktop Audio Interface",
        "description": "2-in 2-out 24-bit USB-C audio interface with 48V phantom power.",
        "price": 179.00,
        "quantity": 9,
        "category": "Audio",
        "tags": ["usb-c", "compact"],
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
        "name": "4K Webcam Pro",
        "description": "Auto-framing desk webcam with dual noise-reducing microphones.",
        "price": 119.99,
        "quantity": 15,
        "category": "Peripherals",
        "tags": ["usb-c", "bestseller"],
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
        "name": "Desktop RAID Enclosure",
        "description": "Dual-bay aluminum drive dock with hardware RAID 0 and RAID 1.",
        "price": 249.50,
        "quantity": 5,
        "category": "Storage",
        "tags": ["usb-c", "low-stock"],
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
    {
        "name": "Smart Ambient Strip",
        "description": "Cuttable RGBWW desk bias light strip with USB-C power cable.",
        "price": 39.99,
        "quantity": 40,
        "category": "Lighting",
        "tags": ["usb-c", "wireless"],
    },
]


def _seed_items_for_user(db, user: User) -> tuple[int, int, int]:
    category_map: dict[str, Category] = {}
    created_categories = 0
    for name in SAMPLE_CATEGORIES:
        existing = db.execute(
            select(Category).where(Category.user_id == user.id, Category.name == name)
        ).scalar_one_or_none()
        if existing is None:
            existing = Category(name=name, user_id=user.id)
            db.add(existing)
            db.flush()
            created_categories += 1
        category_map[name] = existing

    tag_map: dict[str, Tag] = {}
    created_tags = 0
    for name in SAMPLE_TAGS:
        existing = db.execute(
            select(Tag).where(Tag.user_id == user.id, Tag.name == name)
        ).scalar_one_or_none()
        if existing is None:
            existing = Tag(name=name, user_id=user.id)
            db.add(existing)
            db.flush()
            created_tags += 1
        tag_map[name] = existing

    created_products = 0
    for item in SAMPLE_PRODUCTS:
        existing = db.execute(
            select(Product).where(Product.user_id == user.id, Product.name == item["name"])
        ).scalar_one_or_none()
        if existing is None:
            product = Product(
                name=item["name"],
                description=item["description"],
                price=item["price"],
                quantity=item["quantity"],
                category_id=category_map[item["category"]].id,
                user_id=user.id,
            )
            product.tags = [tag_map[t] for t in item["tags"]]
            db.add(product)
            created_products += 1

    return created_categories, created_tags, created_products


def ensure_demo_reviewer() -> None:
    """Create the single demo reviewer account + 14 sample products once (idempotent)."""
    db = SessionLocal(bind=get_engine())
    try:
        user = db.execute(
            select(User).where(User.email == DEMO_EMAIL)
        ).scalar_one_or_none()
        if user is None:
            user = User(
                username=DEMO_USERNAME,
                email=DEMO_EMAIL,
                hashed_password=hash_password(DEMO_PASSWORD),
                is_active=True,
            )
            db.add(user)
            db.flush()
        else:
            has_any_category = db.execute(
                select(Category.id).where(Category.user_id == user.id).limit(1)
            ).scalar_one_or_none()
            has_any_tag = db.execute(
                select(Tag.id).where(Tag.user_id == user.id).limit(1)
            ).scalar_one_or_none()
            has_any_product = db.execute(
                select(Product.id).where(Product.user_id == user.id).limit(1)
            ).scalar_one_or_none()
            if has_any_category is not None or has_any_tag is not None or has_any_product is not None:
                print(f"Demo reviewer account '{DEMO_EMAIL}' already populated; skipping seed.")
                return

        cats, tags, prods = _seed_items_for_user(db, user)
        db.commit()
        print(
            f"Demo reviewer ready ({DEMO_EMAIL}): +{cats} categories, +{tags} tags, +{prods} products."
        )
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def seed(email: str) -> None:
    db = SessionLocal(bind=get_engine())
    try:
        user = db.execute(
            select(User).where(User.email == email.strip().lower())
        ).scalar_one_or_none()
        if user is None:
            raise SystemExit(
                f"No registered user found for '{email}'. Register that account first, then run seed.py."
            )

        cats, tags, prods = _seed_items_for_user(db, user)
        db.commit()
        print(
            f"Seed complete for {user.email}: +{cats} categories, +{tags} tags, +{prods} products."
        )
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed sample inventory for a specific account.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--ensure-demo",
        action="store_true",
        help="Create the demo reviewer account with 14 sample products if it does not exist yet",
    )
    group.add_argument(
        "--email",
        help="Registered account email to seed sample items into",
    )
    args = parser.parse_args()
    if args.ensure_demo:
        ensure_demo_reviewer()
    else:
        seed(args.email)
