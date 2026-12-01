from fastapi.testclient import TestClient

from tests.conftest import register_and_login


def setup_inventory(
    client: TestClient,
    username: str = "testuser",
    email: str = "testuser@example.com",
    category_name: str = "Electronics",
):
    token = register_and_login(client, username=username, email=email)
    headers = {"Authorization": f"Bearer {token}"}
    category = client.post("/categories", headers=headers, json={"name": category_name})
    assert category.status_code == 201, category.text
    return headers, category.json()["id"]


def test_unauthenticated_inventory_reads_return_401(client: TestClient):
    assert client.get("/products").status_code == 401
    assert client.get("/categories").status_code == 401
    assert client.get("/tags").status_code == 401


def test_product_crud_search_and_pagination(client: TestClient):
    headers, category_id = setup_inventory(client)
    product = client.post("/products", headers=headers, json={
        "name": "Keyboard", "description": "Mechanical keyboard", "price": 120,
        "quantity": 5, "category_id": category_id,
    })
    assert product.status_code == 201, product.text
    product_id = product.json()["id"]
    assert product.json()["category"]["name"] == "Electronics"

    listing = client.get(
        f"/products?skip=0&limit=10&category_id={category_id}&max_price=200&search=mech",
        headers=headers,
    )
    assert listing.status_code == 200
    assert len(listing.json()) == 1

    no_match = client.get("/products?search=nonexistent", headers=headers)
    assert no_match.status_code == 200
    assert no_match.json() == []

    updated = client.put(f"/products/{product_id}", headers=headers, json={
        "name": "Keyboard Pro", "description": "Updated keyboard", "price": 150,
        "quantity": 3, "category_id": category_id,
    })
    assert updated.status_code == 200, updated.text
    assert updated.json()["name"] == "Keyboard Pro"

    deleted = client.delete(f"/products/{product_id}", headers=headers)
    assert deleted.status_code == 204
    assert client.get(f"/products/{product_id}", headers=headers).status_code == 404


def test_missing_product_and_category_return_404(client: TestClient):
    headers, _ = setup_inventory(client)
    assert client.get("/products/999", headers=headers).status_code == 404
    assert client.get("/categories/999", headers=headers).status_code == 404


def test_tag_attach_detach_and_delete(client: TestClient):
    headers, category_id = setup_inventory(client)
    product = client.post("/products", headers=headers, json={
        "name": "Mouse", "description": "Wireless mouse", "price": 40,
        "quantity": 10, "category_id": category_id,
    })
    product_id = product.json()["id"]
    tag = client.post("/tags", headers=headers, json={"name": "Accessories"})
    assert tag.status_code == 201, tag.text
    tag_id = tag.json()["id"]

    attached = client.post(f"/products/{product_id}/tags/{tag_id}", headers=headers)
    assert attached.status_code == 200, attached.text
    assert attached.json()["tags"][0]["name"] == "Accessories"

    detached = client.delete(f"/products/{product_id}/tags/{tag_id}", headers=headers)
    assert detached.status_code == 200, detached.text
    assert detached.json()["tags"] == []

    # Re-attach then delete the tag directly to confirm clean many-to-many cleanup
    assert client.post(f"/products/{product_id}/tags/{tag_id}", headers=headers).status_code == 200
    deleted_tag = client.delete(f"/tags/{tag_id}", headers=headers)
    assert deleted_tag.status_code == 204
    assert client.get(f"/tags/{tag_id}", headers=headers).status_code == 404


def test_duplicate_category_returns_conflict(client: TestClient):
    headers, _ = setup_inventory(client)
    response = client.post("/categories", headers=headers, json={"name": "Electronics"})
    assert response.status_code == 409


def test_product_rejects_unknown_category(client: TestClient):
    headers, _ = setup_inventory(client)
    response = client.post("/products", headers=headers, json={
        "name": "Speaker", "description": "Bluetooth speaker", "price": 80,
        "quantity": 4, "category_id": 999,
    })
    assert response.status_code == 404


def test_category_cannot_be_deleted_while_products_use_it(client: TestClient):
    headers, category_id = setup_inventory(client)
    product = client.post("/products", headers=headers, json={
        "name": "Monitor", "description": "External monitor", "price": 220,
        "quantity": 2, "category_id": category_id,
    })
    assert product.status_code == 201
    response = client.delete(f"/categories/{category_id}", headers=headers)
    assert response.status_code == 409


def test_new_user_starts_empty_and_cannot_access_other_users_inventory(client: TestClient):
    # User A creates a category, tag, and product
    headers_a, cat_a_id = setup_inventory(client, username="alice", email="alice@example.com")
    tag_a = client.post("/tags", headers=headers_a, json={"name": "featured"})
    assert tag_a.status_code == 201
    tag_a_id = tag_a.json()["id"]
    prod_a = client.post("/products", headers=headers_a, json={
        "name": "Alice Mic", "description": "Owned by Alice", "price": 99,
        "quantity": 7, "category_id": cat_a_id,
    })
    assert prod_a.status_code == 201
    prod_a_id = prod_a.json()["id"]

    # User B registers fresh -> starts completely empty (0 products, 0 categories, 0 tags)
    token_b = register_and_login(client, username="bob", email="bob@example.com")
    headers_b = {"Authorization": f"Bearer {token_b}"}

    assert client.get("/products", headers=headers_b).json() == []
    assert client.get("/categories", headers=headers_b).json() == []
    assert client.get("/tags", headers=headers_b).json() == []

    # User B cannot read, edit, delete, or reference User A's records
    assert client.get(f"/products/{prod_a_id}", headers=headers_b).status_code == 404
    assert client.delete(f"/products/{prod_a_id}", headers=headers_b).status_code == 404
    assert client.get(f"/categories/{cat_a_id}", headers=headers_b).status_code == 404
    assert client.get(f"/tags/{tag_a_id}", headers=headers_b).status_code == 404
    assert client.post("/products", headers=headers_b, json={
        "name": "Bob Hijack", "description": "Using Alice category", "price": 10,
        "quantity": 1, "category_id": cat_a_id,
    }).status_code == 404

    # User B can reuse the exact same category/tag names independently
    cat_b = client.post("/categories", headers=headers_b, json={"name": "Electronics"})
    assert cat_b.status_code == 201
    tag_b = client.post("/tags", headers=headers_b, json={"name": "featured"})
    assert tag_b.status_code == 201
