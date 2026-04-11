mod device_id;
mod google_drive;

use chrono::Utc;
use reqwest::blocking::Client;
use rusqlite::backup::Backup;
use rusqlite::{params, Connection, OptionalExtension, Result};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
struct Product {
    id: String,
    name: String,
    brand: Option<String>,
    quantity: i32,
    cost_price: f64,
    sale_price: f64,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize, Deserialize)]
struct Brand {
    id: String,
    name: String,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize, Deserialize)]
struct Sale {
    id: String,
    vehicle_number: String,
    customer_name: Option<String>,
    product_id: String,
    quantity_used: i32,
    sale_price: f64,
    created_at: String,
}

#[derive(Serialize, Deserialize)]
struct SaleWithProduct {
    id: String,
    vehicle_number: String,
    customer_name: Option<String>,
    product_id: String,
    product_name: Option<String>,
    quantity_used: i32,
    sale_price: f64,
    created_at: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct License {
    key: String,
    plan_type: String,
    expiry_date: String,
    features: String,
}

#[derive(Serialize, Deserialize)]
struct SyncStatus {
    state: String,
    last_synced_at: Option<String>,
    can_sync: bool,
    reason: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct UpdateStatus {
    enabled: bool,
    current_version: String,
    latest_version: Option<String>,
    has_update: bool,
    release_url: Option<String>,
    message: String,
}

#[derive(Serialize, Deserialize)]
struct AuthState {
    needs_setup: bool,
    is_logged_in: bool,
    business_name: String,
    email: Option<String>,
    requires_license_activation: bool,
}

#[derive(Serialize, Deserialize)]
struct ProfileInfo {
    business_name: String,
    email: String,
}

#[derive(Serialize)]
struct DashboardData {
    total_sales: i32,
    low_stock: Vec<Product>,
}

fn app_storage_dir() -> PathBuf {
    let mut dir = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    dir.push("pos-app");
    dir
}

pub(crate) fn get_db_path() -> String {
    let dir = app_storage_dir();
    let _ = fs::create_dir_all(&dir);
    let new_path = dir.join("pos.db");
    if !new_path.exists() {
        let legacy: Vec<PathBuf> = vec![
            PathBuf::from("pos.db"),
            std::env::current_dir()
                .map(|d| d.join("pos.db"))
                .unwrap_or_else(|_| PathBuf::from("pos.db")),
            std::env::current_dir()
                .map(|d| d.join("src-tauri").join("pos.db"))
                .unwrap_or_else(|_| PathBuf::from("pos.db")),
        ];
        for leg in legacy {
            if leg.exists() && leg.is_file() {
                let _ = fs::copy(&leg, &new_path);
                break;
            }
        }
    }
    new_path.to_string_lossy().into_owned()
}

fn migrate_with_uuid(conn: &Connection, table: &str) -> Result<()> {
    let has_uuid: Option<String> = conn
        .query_row(
            "SELECT name FROM pragma_table_info(?1) WHERE name = 'uuid' LIMIT 1",
            params![table],
            |row| row.get(0),
        )
        .optional()?;
    if has_uuid.is_some() {
        return Ok(());
    }

    if table == "products" {
        conn.execute_batch("DROP TABLE IF EXISTS products_v2;")?;
        conn.execute_batch(
            "CREATE TABLE products_v2 (
                uuid TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                brand TEXT,
                quantity INTEGER NOT NULL,
                cost_price REAL NOT NULL,
                sale_price REAL NOT NULL,
                is_synced INTEGER NOT NULL DEFAULT 0,
                synced_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );",
        )?;
        conn.execute(
            "INSERT INTO products_v2 (uuid, name, brand, quantity, cost_price, sale_price, created_at, updated_at)
             SELECT id, name, brand, quantity, cost_price, sale_price, created_at, updated_at FROM products",
            [],
        )?;
        conn.execute_batch("DROP TABLE products; ALTER TABLE products_v2 RENAME TO products;")?;
    }

    if table == "sales" {
        conn.execute_batch("DROP TABLE IF EXISTS sales_v2;")?;
        conn.execute_batch(
            "CREATE TABLE sales_v2 (
                uuid TEXT PRIMARY KEY,
                vehicle_number TEXT NOT NULL,
                customer_name TEXT,
                product_uuid TEXT NOT NULL,
                quantity_used INTEGER NOT NULL,
                sale_price REAL NOT NULL,
                is_synced INTEGER NOT NULL DEFAULT 0,
                synced_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );",
        )?;
        conn.execute(
            "INSERT INTO sales_v2 (uuid, vehicle_number, customer_name, product_uuid, quantity_used, sale_price, created_at, updated_at)
             SELECT id, vehicle_number, customer_name, product_id, quantity_used, sale_price, created_at, created_at FROM sales",
            [],
        )?;
        conn.execute_batch("DROP TABLE sales; ALTER TABLE sales_v2 RENAME TO sales;")?;
    }
    Ok(())
}

fn init_settings(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS users (
            uuid TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS auth_session (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            user_uuid TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS licenses (
            key TEXT PRIMARY KEY,
            plan_type TEXT NOT NULL,
            expiry_date TEXT NOT NULL,
            features TEXT NOT NULL,
            validated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sync_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            state TEXT NOT NULL,
            last_synced_at TEXT,
            updated_at TEXT NOT NULL
        );",
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO sync_state (id, state, updated_at) VALUES (1, 'Offline', ?1)",
        params![Utc::now().to_rfc3339()],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('api_base_url', '')",
        [],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('business_name', '')",
        [],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('license_activated', '0')",
        [],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('backup_directory', '')",
        [],
    )?;
    Ok(())
}

fn update_sync_state(conn: &Connection, state: &str, last_synced_at: Option<String>) -> Result<()> {
    conn.execute(
        "UPDATE sync_state SET state = ?1, last_synced_at = COALESCE(?2, last_synced_at), updated_at = ?3 WHERE id = 1",
        params![state, last_synced_at, Utc::now().to_rfc3339()],
    )?;
    Ok(())
}

fn get_active_license(conn: &Connection) -> Result<Option<License>> {
    conn.query_row(
        "SELECT key, plan_type, expiry_date, features FROM licenses ORDER BY validated_at DESC LIMIT 1",
        [],
        |row| {
            Ok(License {
                key: row.get(0)?,
                plan_type: row.get(1)?,
                expiry_date: row.get(2)?,
                features: row.get(3)?,
            })
        },
    )
    .optional()
}

fn license_can_sync(_license: Option<License>) -> (bool, Option<String>) {
    (false, Some("Cloud sync is disabled".to_string()))
}

pub fn init_db() -> Result<()> {
    let conn = Connection::open(get_db_path())?;
    conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS products (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            brand TEXT,
            quantity INTEGER NOT NULL,
            cost_price REAL NOT NULL,
            sale_price REAL NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sales (
            id TEXT PRIMARY KEY,
            vehicle_number TEXT NOT NULL,
            customer_name TEXT,
            product_id TEXT NOT NULL,
            quantity_used INTEGER NOT NULL,
            sale_price REAL NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS brands (
            uuid TEXT PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );",
    )?;
    migrate_with_uuid(&conn, "products")?;
    migrate_with_uuid(&conn, "sales")?;
    init_settings(&conn)?;
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;
    Ok(())
}

#[tauri::command]
fn create_brand(name: String) -> Result<String, String> {
    init_db().map_err(|e| e.to_string())?;
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Brand name is required".to_string());
    }
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO brands (uuid, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, trimmed, now.clone(), now],
    )
    .map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
fn list_brands() -> Result<Vec<Brand>, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT uuid, name, created_at, updated_at FROM brands ORDER BY name ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Brand {
                id: row.get(0)?,
                name: row.get(1)?,
                created_at: row.get(2)?,
                updated_at: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

#[tauri::command]
fn update_brand(id: String, name: String) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Brand name is required".to_string());
    }
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE brands SET name = ?1, updated_at = ?2 WHERE uuid = ?3",
        params![trimmed, Utc::now().to_rfc3339(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_brand(id: String) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM brands WHERE uuid = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn create_product(name: String, brand: Option<String>, quantity: i32, cost_price: f64, sale_price: f64) -> Result<String, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO products (uuid, name, brand, quantity, cost_price, sale_price, is_synced, synced_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, NULL, ?7, ?8)",
        params![id, name, brand, quantity, cost_price, sale_price, now.clone(), now],
    )
    .map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
fn list_products() -> Result<Vec<Product>, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT uuid, name, brand, quantity, cost_price, sale_price, created_at, updated_at FROM products ORDER BY updated_at DESC")
        .map_err(|e| e.to_string())?;
    let product_iter = stmt
        .query_map([], |row| {
            Ok(Product {
                id: row.get(0)?,
                name: row.get(1)?,
                brand: row.get(2)?,
                quantity: row.get(3)?,
                cost_price: row.get(4)?,
                sale_price: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut products = Vec::new();
    for product in product_iter {
        products.push(product.map_err(|e| e.to_string())?);
    }
    Ok(products)
}

#[tauri::command]
fn update_product(id: String, name: String, brand: Option<String>, quantity: i32, cost_price: f64, sale_price: f64) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE products SET name = ?1, brand = ?2, quantity = ?3, cost_price = ?4, sale_price = ?5, is_synced = 0, updated_at = ?6 WHERE uuid = ?7",
        params![name, brand, quantity, cost_price, sale_price, now, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_product(id: String) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let count: i32 = conn
        .query_row(
            "SELECT COUNT(*) FROM sales WHERE product_uuid = ?1",
            params![id.clone()],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if count > 0 {
        return Err("Cannot delete product because it is used in sales".to_string());
    }
    conn.execute("DELETE FROM products WHERE uuid = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn create_sale(vehicle_number: String, customer_name: Option<String>, product_id: String, quantity_used: i32, sale_price: f64) -> Result<String, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT quantity FROM products WHERE uuid = ?1")
        .map_err(|e| e.to_string())?;
    let current_quantity: i32 = stmt
        .query_row(params![product_id], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if current_quantity < quantity_used {
        return Err("Insufficient stock".to_string());
    }
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE products SET quantity = quantity - ?1, is_synced = 0, updated_at = ?2 WHERE uuid = ?3",
        params![quantity_used, now.clone(), product_id],
    )
    .map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO sales (uuid, vehicle_number, customer_name, product_uuid, quantity_used, sale_price, is_synced, synced_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, NULL, ?7, ?8)",
        params![id, vehicle_number, customer_name, product_id, quantity_used, sale_price, now.clone(), now],
    )
    .map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
fn update_sale(
    id: String,
    vehicle_number: String,
    customer_name: Option<String>,
    product_id: String,
    quantity_used: i32,
    sale_price: f64,
) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let mut conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let (old_product_id, old_qty): (String, i32) = tx
        .query_row(
            "SELECT product_uuid, quantity_used FROM sales WHERE uuid = ?1",
            params![id.clone()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| e.to_string())?;

    if old_product_id == product_id {
        let delta = quantity_used - old_qty;
        if delta > 0 {
            let current_quantity: i32 = tx
                .query_row(
                    "SELECT quantity FROM products WHERE uuid = ?1",
                    params![product_id.clone()],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            if current_quantity < delta {
                return Err("Insufficient stock for updated quantity".to_string());
            }
            tx.execute(
                "UPDATE products SET quantity = quantity - ?1, is_synced = 0, updated_at = ?2 WHERE uuid = ?3",
                params![delta, Utc::now().to_rfc3339(), product_id.clone()],
            )
            .map_err(|e| e.to_string())?;
        } else if delta < 0 {
            tx.execute(
                "UPDATE products SET quantity = quantity + ?1, is_synced = 0, updated_at = ?2 WHERE uuid = ?3",
                params![-delta, Utc::now().to_rfc3339(), product_id.clone()],
            )
            .map_err(|e| e.to_string())?;
        }
    } else {
        tx.execute(
            "UPDATE products SET quantity = quantity + ?1, is_synced = 0, updated_at = ?2 WHERE uuid = ?3",
            params![old_qty, Utc::now().to_rfc3339(), old_product_id.clone()],
        )
        .map_err(|e| e.to_string())?;

        let new_product_qty: i32 = tx
            .query_row(
                "SELECT quantity FROM products WHERE uuid = ?1",
                params![product_id.clone()],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if new_product_qty < quantity_used {
            return Err("Insufficient stock for selected product".to_string());
        }
        tx.execute(
            "UPDATE products SET quantity = quantity - ?1, is_synced = 0, updated_at = ?2 WHERE uuid = ?3",
            params![quantity_used, Utc::now().to_rfc3339(), product_id.clone()],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.execute(
        "UPDATE sales
         SET vehicle_number = ?1, customer_name = ?2, product_uuid = ?3, quantity_used = ?4, sale_price = ?5, is_synced = 0, updated_at = ?6
         WHERE uuid = ?7",
        params![
            vehicle_number,
            customer_name,
            product_id,
            quantity_used,
            sale_price,
            Utc::now().to_rfc3339(),
            id
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_vehicle_history(vehicle_number: String) -> Result<Vec<Sale>, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT uuid, vehicle_number, customer_name, product_uuid, quantity_used, sale_price, created_at
             FROM sales
             WHERE LOWER(vehicle_number) LIKE '%' || LOWER(?1) || '%'
             ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let sale_iter = stmt
        .query_map(params![vehicle_number], |row| {
            Ok(Sale {
                id: row.get(0)?,
                vehicle_number: row.get(1)?,
                customer_name: row.get(2)?,
                product_id: row.get(3)?,
                quantity_used: row.get(4)?,
                sale_price: row.get(5)?,
                created_at: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut sales = Vec::new();
    for sale in sale_iter {
        sales.push(sale.map_err(|e| e.to_string())?);
    }
    Ok(sales)
}

#[tauri::command]
fn get_vehicle_suggestions(query: String, limit: Option<i32>) -> Result<Vec<String>, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let max = limit.unwrap_or(8).max(1);
    let mut stmt = conn
        .prepare(
            "SELECT DISTINCT vehicle_number
             FROM sales
             WHERE LOWER(vehicle_number) LIKE '%' || LOWER(?1) || '%'
             ORDER BY vehicle_number ASC
             LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![query, max], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

#[tauri::command]
fn list_sales(limit: Option<i32>) -> Result<Vec<SaleWithProduct>, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let sales_limit = limit.unwrap_or(100);
    let mut stmt = conn
        .prepare(
            "SELECT s.uuid, s.vehicle_number, s.customer_name, s.product_uuid, p.name, s.quantity_used, s.sale_price, s.created_at
             FROM sales s
             LEFT JOIN products p ON p.uuid = s.product_uuid
             ORDER BY s.created_at DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let sale_iter = stmt
        .query_map(params![sales_limit], |row| {
            Ok(SaleWithProduct {
                id: row.get(0)?,
                vehicle_number: row.get(1)?,
                customer_name: row.get(2)?,
                product_id: row.get(3)?,
                product_name: row.get(4)?,
                quantity_used: row.get(5)?,
                sale_price: row.get(6)?,
                created_at: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut sales = Vec::new();
    for sale in sale_iter {
        sales.push(sale.map_err(|e| e.to_string())?);
    }
    Ok(sales)
}

#[tauri::command]
fn get_dashboard_data() -> Result<DashboardData, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT COUNT(*) FROM sales WHERE DATE(created_at) = DATE('now')")
        .map_err(|e| e.to_string())?;
    let total_sales: i32 = stmt.query_row([], |row| row.get(0)).map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT uuid, name, brand, quantity, cost_price, sale_price, created_at, updated_at FROM products WHERE quantity < 5")
        .map_err(|e| e.to_string())?;
    let product_iter = stmt
        .query_map([], |row| {
            Ok(Product {
                id: row.get(0)?,
                name: row.get(1)?,
                brand: row.get(2)?,
                quantity: row.get(3)?,
                cost_price: row.get(4)?,
                sale_price: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut low_stock = Vec::new();
    for product in product_iter {
        low_stock.push(product.map_err(|e| e.to_string())?);
    }
    Ok(DashboardData { total_sales, low_stock })
}

/// From `.env` → `VITE_API_BASE_URL`, embedded at `tauri build` / `tauri dev` when scripts load dotenv.
fn api_base_url_from_env_build() -> String {
    option_env!("VITE_API_BASE_URL")
        .unwrap_or("")
        .trim()
        .trim_end_matches('/')
        .to_string()
}

fn get_api_base_url(conn: &Connection) -> Result<String> {
    let from_env = api_base_url_from_env_build();
    if !from_env.is_empty() {
        return Ok(from_env);
    }
    let value: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = 'api_base_url'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    Ok(value
        .unwrap_or_default()
        .trim()
        .trim_end_matches('/')
        .to_string())
}

fn hash_password(password: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(password.as_bytes());
    format!("{:x}", hasher.finalize())
}

fn get_business_name(conn: &Connection) -> Result<String> {
    let value: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = 'business_name'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    Ok(value.unwrap_or_else(|| "POS Pro".to_string()))
}

const LICENSE_VERIFY_URL: &str = "http://api.letscompare.pk/api/pos/verify/license";

/// Sent on every license verification so the server can bind the key to this installation.
fn verify_license_online(license_key: &str) -> Result<(), String> {
    let device_id = device_id::stable_device_id();
    let client = Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let body = json!({
        "license_key": license_key,
        "key": license_key,
        "device_id": device_id,
        "device_fingerprint": device_id,
        "app": "pos",
        "app_version": app_version_for_display(),
    });
    let response = client
        .post(LICENSE_VERIFY_URL)
        .header("Accept", "application/json")
        .json(&body)
        .send()
        .map_err(|e| format!("License verification failed: {}", e))?;

    let status = response.status();
    let text = response.text().unwrap_or_default();
    if !status.is_success() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
            let msg = v
                .get("message")
                .or_else(|| v.get("error"))
                .and_then(|x| x.as_str());
            if let Some(m) = msg {
                return Err(m.to_string());
            }
        }
        return Err(format!(
            "License verification failed (HTTP {})",
            status.as_u16()
        ));
    }
    if text.trim().is_empty() {
        return Ok(());
    }
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Ok(());
    };
    let bad = v.get("valid").and_then(|x| x.as_bool()) == Some(false)
        || v.get("success").and_then(|x| x.as_bool()) == Some(false)
        || v.get("isValid").and_then(|x| x.as_bool()) == Some(false);
    if bad {
        let msg = v
            .get("message")
            .or_else(|| v.get("error"))
            .and_then(|x| x.as_str())
            .unwrap_or("Invalid license key");
        return Err(msg.to_string());
    }
    Ok(())
}

/// Clears activation, stored license row, and session. Used when the server rejects this device.
fn revoke_license_and_logout(conn: &Connection) -> Result<(), String> {
    conn.execute(
        "UPDATE app_settings SET value = '0' WHERE key = 'license_activated'",
        [],
    )
    .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM licenses", [])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM auth_session WHERE id = 1", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn is_license_activated(conn: &Connection) -> Result<bool> {
    let value: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = 'license_activated'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    Ok(value.unwrap_or_else(|| "0".to_string()) == "1")
}

#[tauri::command]
fn get_auth_state() -> Result<AuthState, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let users_count: i32 = conn
        .query_row("SELECT COUNT(*) FROM users", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    let session_user: Option<String> = conn
        .query_row(
            "SELECT u.username
             FROM auth_session s
             JOIN users u ON u.uuid = s.user_uuid
             WHERE s.id = 1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let business_name = get_business_name(&conn).map_err(|e| e.to_string())?;
    let activated = is_license_activated(&conn).map_err(|e| e.to_string())?;
    let has_license_row = get_active_license(&conn)
        .map_err(|e| e.to_string())?
        .is_some();
    // Must be activated and have a stored key row for periodic device checks (older DBs may lack the row).
    let requires_license_activation = !activated || !has_license_row;
    Ok(AuthState {
        needs_setup: users_count == 0,
        is_logged_in: users_count > 0 && session_user.is_some(),
        business_name,
        email: session_user,
        requires_license_activation,
    })
}

#[tauri::command]
fn activate_license(license_key: String) -> Result<(), String> {
    let key = license_key.trim();
    if key.is_empty() {
        return Err("License key is required".to_string());
    }
    verify_license_online(key)?;
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES ('license_activated', '1')
         ON CONFLICT(key) DO UPDATE SET value = '1'",
        [],
    )
    .map_err(|e| e.to_string())?;
    let license = License {
        key: key.to_string(),
        plan_type: "offline".to_string(),
        expiry_date: "2099-12-31T00:00:00Z".to_string(),
        features: json!({"sync": false}).to_string(),
    };
    conn.execute(
        "INSERT OR REPLACE INTO licenses (key, plan_type, expiry_date, features, validated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            license.key,
            license.plan_type,
            license.expiry_date,
            license.features,
            Utc::now().to_rfc3339()
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn setup_first_user(business_name: String, username: String, password: String) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let mut conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let users_count: i32 = tx
        .query_row("SELECT COUNT(*) FROM users", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if users_count > 0 {
        return Err("Setup already completed".to_string());
    }
    let activated: Option<String> = tx
        .query_row(
            "SELECT value FROM app_settings WHERE key = 'license_activated'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if activated.unwrap_or_else(|| "0".to_string()) != "1" {
        return Err("Activate license key before setup".to_string());
    }
    let user = username.trim();
    let biz = business_name.trim();
    if user.is_empty() || password.is_empty() || biz.is_empty() {
        return Err("Business name, email and password are required".to_string());
    }
    if !user.contains('@') {
        return Err("Please enter a valid email address".to_string());
    }
    let user_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO users (uuid, username, password_hash, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![user_id.clone(), user, hash_password(&password), Utc::now().to_rfc3339()],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO app_settings (key, value) VALUES ('business_name', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![biz],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT OR REPLACE INTO auth_session (id, user_uuid, created_at) VALUES (1, ?1, ?2)",
        params![user_id, Utc::now().to_rfc3339()],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn login(username: String, password: String) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    if !is_license_activated(&conn).map_err(|e| e.to_string())? {
        return Err(
            "License is not active on this computer. Enter your license key on the activation screen."
                .to_string(),
        );
    }
    if get_active_license(&conn)
        .map_err(|e| e.to_string())?
        .is_none()
    {
        return Err(
            "License data is missing. Enter your license key on the activation screen.".to_string(),
        );
    }
    let user = username.trim();
    let db_user: Option<(String, String)> = conn
        .query_row(
            "SELECT uuid, password_hash FROM users WHERE LOWER(username) = LOWER(?1)",
            params![user],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some((user_id, hash)) = db_user else {
        return Err("Invalid username or password".to_string());
    };
    if hash_password(&password) != hash {
        return Err("Invalid username or password".to_string());
    }
    conn.execute(
        "INSERT OR REPLACE INTO auth_session (id, user_uuid, created_at) VALUES (1, ?1, ?2)",
        params![user_id, Utc::now().to_rfc3339()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn logout() -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM auth_session WHERE id = 1", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_profile_info() -> Result<ProfileInfo, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let email: String = conn
        .query_row(
            "SELECT u.username
             FROM auth_session s
             JOIN users u ON u.uuid = s.user_uuid
             WHERE s.id = 1",
            [],
            |row| row.get(0),
        )
        .map_err(|_| "Not logged in".to_string())?;
    let business_name = get_business_name(&conn).map_err(|e| e.to_string())?;
    Ok(ProfileInfo { business_name, email })
}

#[tauri::command]
fn change_password(current_password: String, new_password: String) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    if new_password.trim().len() < 6 {
        return Err("New password must be at least 6 characters".to_string());
    }
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let (user_id, existing_hash): (String, String) = conn
        .query_row(
            "SELECT u.uuid, u.password_hash
             FROM auth_session s
             JOIN users u ON u.uuid = s.user_uuid
             WHERE s.id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| "Not logged in".to_string())?;
    if hash_password(&current_password) != existing_hash {
        return Err("Current password is incorrect".to_string());
    }
    conn.execute(
        "UPDATE users SET password_hash = ?1 WHERE uuid = ?2",
        params![hash_password(&new_password), user_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn set_api_base_url(url: String) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES ('api_base_url', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![url],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_stored_api_base_url() -> Result<String, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    get_api_base_url(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_app_version() -> String {
    app_version_for_display()
}

fn basic_license_check(key: &str) -> bool {
    let allowed = key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    allowed && key.len() >= 12
}

#[derive(Deserialize)]
struct GithubReleaseResponse {
    tag_name: Option<String>,
    html_url: Option<String>,
}

fn parse_version_numbers(value: &str) -> Vec<i32> {
    let cleaned = value.trim().trim_start_matches('v');
    cleaned
        .split('.')
        .map(|part| part.parse::<i32>().unwrap_or(0))
        .collect()
}

fn compare_semver(a: &str, b: &str) -> Ordering {
    let mut pa = parse_version_numbers(a);
    let mut pb = parse_version_numbers(b);
    let max_len = pa.len().max(pb.len());
    pa.resize(max_len, 0);
    pb.resize(max_len, 0);
    pa.cmp(&pb)
}

/// Set at compile time in `build.rs` from `../package.json` (`cargo:rustc-env=APP_RELEASE_VERSION`).
fn app_version_for_display() -> String {
    env!("APP_RELEASE_VERSION").to_string()
}

/// Accepts `owner/repo` or a GitHub repo URL; returns `owner/repo` for the REST API.
fn github_repo_slug(repo: &str) -> Option<String> {
    let s = repo.trim();
    if s.is_empty() {
        return None;
    }
    if !s.contains("://") {
        let mut parts = s.split('/').filter(|p| !p.is_empty());
        let owner = parts.next()?;
        let name = parts.next()?;
        let name = name.strip_suffix(".git").unwrap_or(name);
        return Some(format!("{}/{}", owner, name));
    }
    let after_host = s
        .split_once("github.com/")
        .map(|(_, rest)| rest)
        .or_else(|| s.split_once("github.com:").map(|(_, rest)| rest))?;
    let mut parts = after_host.split('/').filter(|p| !p.is_empty());
    let owner = parts.next()?;
    let name = parts.next()?;
    let name = name.strip_suffix(".git").unwrap_or(name);
    Some(format!("{}/{}", owner, name))
}

#[tauri::command]
fn check_for_updates() -> Result<UpdateStatus, String> {
    let current_version = app_version_for_display();
    let repo = option_env!("APP_UPDATE_REPO").unwrap_or("").trim().to_string();
    if repo.is_empty() {
        return Ok(UpdateStatus {
            enabled: false,
            current_version,
            latest_version: None,
            has_update: false,
            release_url: None,
            message: "Update check is not configured for this build".to_string(),
        });
    }

    let slug = github_repo_slug(&repo).ok_or_else(|| {
        "Invalid APP_UPDATE_REPO: use owner/repo or a https://github.com/owner/repo URL".to_string()
    })?;
    let endpoint = format!(
        "https://api.github.com/repos/{}/releases/latest",
        slug
    );
    let client = Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get(endpoint)
        .header("User-Agent", "pos-updater")
        .send()
        .map_err(|e| format!("Unable to check updates: {}", e))?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = if status.as_u16() == 404 {
            " — publish at least one GitHub Release, or the repo may be private or missing"
        } else {
            ""
        };
        return Err(format!(
            "Unable to check updates (status {}){}",
            status, detail
        ));
    }

    let release = response
        .json::<GithubReleaseResponse>()
        .map_err(|e| e.to_string())?;
    let latest_version = release
        .tag_name
        .unwrap_or_default()
        .trim()
        .trim_start_matches('v')
        .to_string();
    if latest_version.is_empty() {
        return Err("Latest release version is missing".to_string());
    }
    let cmp = compare_semver(&current_version, &latest_version);
    let has_update = cmp == Ordering::Less;
    let message = match cmp {
        Ordering::Less => format!("Update available: v{}", latest_version),
        Ordering::Greater => format!(
            "This app is v{} (newer than the latest GitHub release v{}).",
            current_version, latest_version
        ),
        Ordering::Equal => "You are using the latest version".to_string(),
    };

    Ok(UpdateStatus {
        enabled: true,
        current_version,
        latest_version: Some(latest_version),
        has_update,
        release_url: release.html_url,
        message,
    })
}

/// Re-validates the stored license + device binding with your API (call from UI on a timer).
#[tauri::command]
fn periodic_license_check() -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    if !is_license_activated(&conn).map_err(|e| e.to_string())? {
        return Ok(());
    }
    let Some(license) = get_active_license(&conn).map_err(|e| e.to_string())? else {
        return Ok(());
    };
    if let Err(e) = verify_license_online(&license.key) {
        revoke_license_and_logout(&conn)?;
        return Err(format!(
            "License is no longer valid for this computer: {}",
            e
        ));
    }
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES ('license_last_verified_at', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![Utc::now().to_rfc3339()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_installation_device_id() -> Result<String, String> {
    Ok(device_id::stable_device_id())
}

#[tauri::command]
fn save_license_key(key: String) -> Result<License, String> {
    init_db().map_err(|e| e.to_string())?;
    if !basic_license_check(&key) {
        return Err("Invalid license key format".to_string());
    }
    verify_license_online(key.trim())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;

    let plan_type = "offline".to_string();
    let expiry_date = "2099-12-31T00:00:00Z".to_string();
    let features = json!({"sync": false}).to_string();

    let license = License {
        key: key.clone(),
        plan_type,
        expiry_date,
        features,
    };
    conn.execute(
        "INSERT OR REPLACE INTO licenses (key, plan_type, expiry_date, features, validated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            license.key,
            license.plan_type,
            license.expiry_date,
            license.features,
            Utc::now().to_rfc3339()
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(license)
}

#[tauri::command]
fn get_license_info() -> Result<Option<License>, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    get_active_license(&conn).map_err(|e| e.to_string())
}

fn perform_sync_once() -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    update_sync_state(&conn, "Disabled", None).map_err(|e| e.to_string())?;
    Err("Cloud sync is disabled. Only license verification uses the network.".to_string())
}

#[tauri::command]
fn sync_now() -> Result<String, String> {
    perform_sync_once().map(|_| "Synced".to_string())
}

#[tauri::command]
fn get_sync_status() -> Result<SyncStatus, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let (can_sync, reason) = license_can_sync(get_active_license(&conn).map_err(|e| e.to_string())?);
    let (state, last_synced_at): (String, Option<String>) = conn
        .query_row(
            "SELECT state, last_synced_at FROM sync_state WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    Ok(SyncStatus {
        state,
        last_synced_at,
        can_sync,
        reason,
    })
}

#[tauri::command]
fn export_backup(target_path: String) -> Result<String, String> {
    init_db().map_err(|e| e.to_string())?;
    let target = target_path.trim();
    if target.is_empty() {
        return Err("Choose a file path for the backup".to_string());
    }
    let to = Path::new(target);
    if let Some(parent) = to.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    let main_path = get_db_path();
    let mut src_conn = Connection::open(&main_path).map_err(|e| e.to_string())?;
    let mut dst_conn = Connection::open(target).map_err(|e| e.to_string())?;
    {
        let backup = Backup::new(&mut src_conn, &mut dst_conn).map_err(|e| e.to_string())?;
        backup
            .run_to_completion(5, Duration::ZERO, None)
            .map_err(|e| e.to_string())?;
    }
    Ok(target.to_string())
}

#[tauri::command]
fn import_backup(source_path: String) -> Result<String, String> {
    let from = Path::new(source_path.trim());
    if !from.exists() || !from.is_file() {
        return Err("Backup file not found".to_string());
    }
    let main_path = get_db_path();
    let mut src_conn = Connection::open(from).map_err(|e| e.to_string())?;
    let mut dst_conn = Connection::open(&main_path).map_err(|e| e.to_string())?;
    {
        let backup = Backup::new(&mut src_conn, &mut dst_conn).map_err(|e| e.to_string())?;
        backup
            .run_to_completion(5, Duration::ZERO, None)
            .map_err(|e| e.to_string())?;
    }
    init_db().map_err(|e| e.to_string())?;
    Ok(main_path)
}

fn get_backup_dir_from_settings(conn: &Connection) -> Result<String> {
    let value: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = 'backup_directory'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    Ok(value.unwrap_or_default())
}

#[tauri::command]
fn get_backup_directory() -> Result<String, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    get_backup_dir_from_settings(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_backup_directory(path: String) -> Result<(), String> {
    init_db().map_err(|e| e.to_string())?;
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Choose a folder first".to_string());
    }
    let p = Path::new(trimmed);
    if !p.is_dir() {
        return Err("Path must be an existing folder".to_string());
    }
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES ('backup_directory', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![trimmed],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn export_backup_to_folder() -> Result<String, String> {
    init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let dir = get_backup_dir_from_settings(&conn).map_err(|e| e.to_string())?;
    if dir.trim().is_empty() {
        return Err("Set a backup folder first (License & backup)".to_string());
    }
    let folder = Path::new(dir.trim());
    if !folder.is_dir() {
        return Err("Backup folder no longer exists. Choose it again.".to_string());
    }
    let name = format!(
        "pos-backup-{}.db",
        Utc::now().format("%Y-%m-%d-%H%M%S")
    );
    let target = folder.join(name);
    let target_str = target.to_string_lossy().into_owned();
    export_backup(target_str.clone())?;
    Ok(target_str)
}

fn load_dotenv_from_project_root() {
    if let Some(root) = Path::new(env!("CARGO_MANIFEST_DIR")).parent() {
        let _ = dotenvy::from_path(root.join(".env"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let _ = dotenvy::from_path(dir.join(".env"));
        }
    }
    let _ = dotenvy::dotenv();
}

pub fn run() {
    load_dotenv_from_project_root();
    init_db().expect("Failed to initialize database");
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_auth_state,
            activate_license,
            setup_first_user,
            login,
            logout,
            get_profile_info,
            change_password,
            create_brand,
            list_brands,
            update_brand,
            delete_brand,
            create_product,
            list_products,
            update_product,
            delete_product,
            create_sale,
            update_sale,
            list_sales,
            get_vehicle_history,
            get_vehicle_suggestions,
            get_dashboard_data,
            save_license_key,
            get_license_info,
            set_api_base_url,
            get_stored_api_base_url,
            get_app_version,
            get_installation_device_id,
            periodic_license_check,
            check_for_updates,
            sync_now,
            get_sync_status,
            export_backup,
            export_backup_to_folder,
            import_backup,
            get_backup_directory,
            set_backup_directory,
            google_drive::google_drive_get_status,
            google_drive::google_drive_connect,
            google_drive::google_drive_disconnect,
            google_drive::google_drive_backup_now
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}