//! Google Drive OAuth 2.0 (desktop loopback) + SQLite backup upload.
//! Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` (see `.env.example`).

use crate::get_db_path;
use chrono::Utc;
use reqwest::blocking::Client;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde::Serialize;
use serde_json::json;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use urlencoding::encode;

/// Emitted when background OAuth finishes (success or failure).
pub const GOOGLE_DRIVE_OAUTH_EVENT: &str = "google-drive-oauth";

static OAUTH_FLOW_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Serialize)]
pub struct GoogleDriveOAuthResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Fixed loopback port for the temporary HTTP server (must match the port in `redirect_uri()`).
const OAUTH_LOOPBACK_PORT: u16 = 8723;
const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive.file";

/// Google compares this string **exactly** to “Authorized redirect URIs” (path, slash, host, port).
/// Default has **no** trailing slash — many console setups use `http://127.0.0.1:8723` without `/`.
/// Override with `GOOGLE_OAUTH_REDIRECT_URI` if your client is registered differently (e.g. with `/`).
/// Do not use `localhost` here unless you register that exact host — `localhost` ≠ `127.0.0.1`.
fn redirect_uri() -> String {
    std::env::var("GOOGLE_OAUTH_REDIRECT_URI")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("http://127.0.0.1:{}", OAUTH_LOOPBACK_PORT))
}

const KEY_ACCESS: &str = "google_access_token";
const KEY_REFRESH: &str = "google_refresh_token";
const KEY_EXPIRY: &str = "google_token_expiry_unix";
/// Cached Drive folder id for [`BACKUP_FOLDER_NAME`].
const KEY_BACKUP_FOLDER_ID: &str = "google_drive_backup_folder_id";

/// Top-level Drive folder where SQLite backups are stored (created if missing).
const BACKUP_FOLDER_NAME: &str = "POS backups";

#[derive(Serialize)]
pub struct GoogleDriveStatus {
    pub connected: bool,
}

fn google_client_id() -> Result<String, String> {
    std::env::var("GOOGLE_CLIENT_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            "Missing GOOGLE_CLIENT_ID. Add it to .env in the project root (see .env.example), then restart the app."
                .to_string()
        })
}

fn google_client_secret() -> Result<String, String> {
    std::env::var("GOOGLE_CLIENT_SECRET")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            "Missing GOOGLE_CLIENT_SECRET. Add it to .env in the project root, then restart the app."
                .to_string()
        })
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    #[serde(default)]
    expires_in: Option<u64>,
    refresh_token: Option<String>,
}

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn save_tokens(conn: &Connection, access: &str, refresh: Option<&str>, expires_in: Option<u64>) -> Result<(), String> {
    let expiry = expires_in.map(|s| now_unix() + s as i64).unwrap_or(now_unix() + 3600);
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![KEY_ACCESS, access],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![KEY_EXPIRY, expiry.to_string()],
    )
    .map_err(|e| e.to_string())?;
    if let Some(r) = refresh {
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![KEY_REFRESH, r],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT value FROM app_settings WHERE key = ?1",
        params![key],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

fn clear_google_tokens(conn: &Connection) -> Result<(), String> {
    for k in [KEY_ACCESS, KEY_REFRESH, KEY_EXPIRY, KEY_BACKUP_FOLDER_ID] {
        conn.execute("DELETE FROM app_settings WHERE key = ?1", params![k])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn refresh_access_token(conn: &Connection) -> Result<String, String> {
    let refresh = get_setting(conn, KEY_REFRESH)?
        .ok_or_else(|| "Not connected to Google Drive".to_string())?;
    let client = Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let body = format!(
        "client_id={}&client_secret={}&refresh_token={}&grant_type=refresh_token",
        encode(google_client_id()?.as_str()),
        encode(google_client_secret()?.as_str()),
        encode(refresh.as_str())
    );
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let t = resp.text().unwrap_or_default();
        return Err(format!("Token refresh failed: {}", t));
    }
    let tr: TokenResponse = resp.json().map_err(|e| e.to_string())?;
    save_tokens(
        conn,
        &tr.access_token,
        None,
        tr.expires_in,
    )?;
    Ok(tr.access_token)
}

fn ensure_valid_access_token(conn: &Connection) -> Result<String, String> {
    let access = get_setting(conn, KEY_ACCESS)?
        .ok_or_else(|| "Not connected to Google Drive".to_string())?;
    let expiry_str = get_setting(conn, KEY_EXPIRY)?.unwrap_or_default();
    let expiry: i64 = expiry_str.parse().unwrap_or(0);
    if now_unix() < expiry - 120 {
        return Ok(access);
    }
    refresh_access_token(conn)
}

/// Run loopback OAuth: open browser, wait for redirect with `code`, exchange tokens, store in DB.
pub fn oauth_connect_blocking() -> Result<(), String> {
    let listener = TcpListener::bind(("127.0.0.1", OAUTH_LOOPBACK_PORT))
        .map_err(|e| format!("Could not bind 127.0.0.1:{} — {}", OAUTH_LOOPBACK_PORT, e))?;
    listener
        .set_nonblocking(false)
        .map_err(|e| e.to_string())?;

    let state: String = uuid::Uuid::new_v4().to_string();
    let cid = google_client_id()?;
    let redir = redirect_uri();
    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=offline&prompt=consent&state={}",
        encode(cid.as_str()),
        encode(redir.as_str()),
        encode(DRIVE_SCOPE),
        encode(state.as_str())
    );

    open::that(&auth_url).map_err(|e| format!("Could not open browser: {}", e))?;

    let (mut stream, _) = listener
        .accept()
        .map_err(|e| format!("OAuth redirect failed: {}", e))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(60)));

    let mut buf = [0u8; 16384];
    let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
    let req = String::from_utf8_lossy(&buf[..n]);

    let line = req.lines().next().unwrap_or("");
    let path_part = line.split_whitespace().nth(1).unwrap_or("");
    let query = path_part.split('?').nth(1).unwrap_or("");

    let mut code: Option<String> = None;
    let mut got_state: Option<String> = None;
    for pair in query.split('&') {
        let mut kv = pair.splitn(2, '=');
        let k = kv.next().unwrap_or("");
        let v = kv.next().unwrap_or("");
        if k == "code" {
            code = Some(urlencoding::decode(v).map(|c| c.into_owned()).unwrap_or_else(|_| v.to_string()));
        }
        if k == "state" {
            got_state = Some(urlencoding::decode(v).map(|c| c.into_owned()).unwrap_or_else(|_| v.to_string()));
        }
    }

    if got_state.as_deref() != Some(state.as_str()) {
        let body = "HTTP/1.1 400 Bad Request\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nInvalid state";
        let _ = stream.write_all(body.as_bytes());
        return Err("OAuth state mismatch".to_string());
    }

    let code = code.ok_or_else(|| "Missing authorization code".to_string())?;

    let body = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n<!DOCTYPE html><html><body><p>Google Drive connected. You can close this window and return to POS.</p></body></html>";
    let _ = stream.write_all(body.as_bytes());

    let client = Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let token_body = format!(
        "code={}&client_id={}&client_secret={}&redirect_uri={}&grant_type=authorization_code",
        encode(code.as_str()),
        encode(cid.as_str()),
        encode(google_client_secret()?.as_str()),
        encode(redir.as_str())
    );
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(token_body)
        .send()
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let t = resp.text().unwrap_or_default();
        return Err(format!("Token exchange failed: {}", t));
    }
    let tr: TokenResponse = resp.json().map_err(|e| e.to_string())?;
    let refresh = tr
        .refresh_token
        .ok_or_else(|| "Google did not return a refresh token. Revoke app access in Google Account settings and try again.".to_string())?;

    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    save_tokens(
        &conn,
        &tr.access_token,
        Some(refresh.as_str()),
        tr.expires_in,
    )?;
    Ok(())
}

fn backup_db_to_vec() -> Result<Vec<u8>, String> {
    use rusqlite::backup::Backup;
    let main_path = get_db_path();
    let tmp = std::env::temp_dir().join(format!("pos-gdrive-upload-{}.db", Utc::now().timestamp_millis()));
    {
        let mut src_conn = Connection::open(&main_path).map_err(|e| e.to_string())?;
        let mut dst_conn = Connection::open(&tmp).map_err(|e| e.to_string())?;
        let backup = Backup::new(&mut src_conn, &mut dst_conn).map_err(|e| e.to_string())?;
        backup
            .run_to_completion(5, std::time::Duration::ZERO, None)
            .map_err(|e| e.to_string())?;
    }
    let bytes = std::fs::read(&tmp).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&tmp);
    Ok(bytes)
}

fn save_backup_folder_id(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![KEY_BACKUP_FOLDER_ID, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Finds or creates `BACKUP_FOLDER_NAME` under My Drive and caches its id.
fn resolve_pos_backups_folder_id(access_token: &str, conn: &Connection) -> Result<String, String> {
    let client = Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;

    if let Some(cached) = get_setting(conn, KEY_BACKUP_FOLDER_ID)?
        .filter(|s| !s.trim().is_empty())
    {
        let r = client
            .get(format!(
                "https://www.googleapis.com/drive/v3/files/{}",
                cached.trim()
            ))
            .query(&[("fields", "id")])
            .header(
                "Authorization",
                format!("Bearer {}", access_token),
            )
            .send()
            .map_err(|e| e.to_string())?;
        if r.status().is_success() {
            return Ok(cached.trim().to_string());
        }
        conn.execute(
            "DELETE FROM app_settings WHERE key = ?1",
            params![KEY_BACKUP_FOLDER_ID],
        )
        .map_err(|e| e.to_string())?;
    }

    let q = format!(
        "mimeType = 'application/vnd.google-apps.folder' and name = '{}' and trashed = false",
        BACKUP_FOLDER_NAME.replace('\'', "\\'")
    );
    let list = client
        .get("https://www.googleapis.com/drive/v3/files")
        .query(&[("q", q.as_str()), ("fields", "files(id)"), ("pageSize", "5"), ("spaces", "drive")])
        .header(
            "Authorization",
            format!("Bearer {}", access_token),
        )
        .send()
        .map_err(|e| e.to_string())?;
    if !list.status().is_success() {
        let t = list.text().unwrap_or_default();
        return Err(format!("Drive list folders failed: {}", t));
    }
    let v: serde_json::Value = list.json().map_err(|e| e.to_string())?;
    if let Some(arr) = v.get("files").and_then(|x| x.as_array()) {
        if let Some(first) = arr.first().and_then(|f| f.get("id").and_then(|i| i.as_str())) {
            save_backup_folder_id(conn, first)?;
            return Ok(first.to_string());
        }
    }

    let create_body = json!({
        "name": BACKUP_FOLDER_NAME,
        "mimeType": "application/vnd.google-apps.folder"
    });
    let created = client
        .post("https://www.googleapis.com/drive/v3/files")
        .query(&[("fields", "id")])
        .header(
            "Authorization",
            format!("Bearer {}", access_token),
        )
        .header("Content-Type", "application/json; charset=UTF-8")
        .json(&create_body)
        .send()
        .map_err(|e| e.to_string())?;
    if !created.status().is_success() {
        let t = created.text().unwrap_or_default();
        return Err(format!("Drive create folder failed: {}", t));
    }
    let cv: serde_json::Value = created.json().map_err(|e| e.to_string())?;
    let id = cv
        .get("id")
        .and_then(|x| x.as_str())
        .ok_or_else(|| "Drive did not return folder id".to_string())?;
    save_backup_folder_id(conn, id)?;
    Ok(id.to_string())
}

fn upload_multipart(
    access_token: &str,
    parent_folder_id: &str,
    filename: &str,
    file_bytes: &[u8],
) -> Result<String, String> {
    let boundary = "pos_boundary_drive_upload";
    let meta = json!({
        "name": filename,
        "mimeType": "application/x-sqlite3",
        "parents": [parent_folder_id]
    });
    let mut body: Vec<u8> = Vec::new();
    body.extend_from_slice(format!("--{}\r\n", boundary).as_bytes());
    body.extend_from_slice(b"Content-Type: application/json; charset=UTF-8\r\n\r\n");
    body.extend_from_slice(meta.to_string().as_bytes());
    body.extend_from_slice(format!("\r\n--{}\r\n", boundary).as_bytes());
    body.extend_from_slice(b"Content-Type: application/octet-stream\r\n\r\n");
    body.extend_from_slice(file_bytes);
    body.extend_from_slice(format!("\r\n--{}--\r\n", boundary).as_bytes());

    let client = Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .post("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink")
        .header(
            "Content-Type",
            format!("multipart/related; boundary={}", boundary),
        )
        .header("Authorization", format!("Bearer {}", access_token))
        .body(body)
        .send()
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let t = resp.text().unwrap_or_default();
        return Err(format!("Drive upload failed: {}", t));
    }
    let v: serde_json::Value = resp.json().map_err(|e| e.to_string())?;
    let id = v
        .get("id")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    Ok(id)
}

pub fn get_status(conn: &Connection) -> Result<GoogleDriveStatus, String> {
    let connected = get_setting(conn, KEY_REFRESH)?
        .map(|s| !s.is_empty())
        .unwrap_or(false);
    Ok(GoogleDriveStatus { connected })
}

#[tauri::command]
pub fn google_drive_get_status() -> Result<GoogleDriveStatus, String> {
    crate::init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    get_status(&conn)
}

/// Starts OAuth on a **background thread** and returns immediately so the UI does not freeze.
/// Listen for [`GOOGLE_DRIVE_OAUTH_EVENT`] for the outcome.
#[tauri::command]
pub fn google_drive_connect(app: AppHandle) -> Result<(), String> {
    crate::init_db().map_err(|e| e.to_string())?;
    google_client_id()?;
    google_client_secret()?;

    if OAUTH_FLOW_IN_PROGRESS
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Google sign-in is already in progress. Finish or close the browser tab first.".to_string());
    }

    std::thread::spawn(move || {
        struct ClearOauthFlag;
        impl Drop for ClearOauthFlag {
            fn drop(&mut self) {
                OAUTH_FLOW_IN_PROGRESS.store(false, Ordering::SeqCst);
            }
        }
        let _clear = ClearOauthFlag;

        let result = oauth_connect_blocking();
        let payload = match result {
            Ok(()) => GoogleDriveOAuthResult {
                ok: true,
                error: None,
            },
            Err(e) => GoogleDriveOAuthResult {
                ok: false,
                error: Some(e),
            },
        };
        let _ = app.emit_all(GOOGLE_DRIVE_OAUTH_EVENT, payload);
    });

    Ok(())
}

#[tauri::command]
pub fn google_drive_disconnect() -> Result<(), String> {
    crate::init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    clear_google_tokens(&conn)
}

#[tauri::command]
pub fn google_drive_backup_now() -> Result<String, String> {
    crate::init_db().map_err(|e| e.to_string())?;
    let conn = Connection::open(get_db_path()).map_err(|e| e.to_string())?;
    let access = ensure_valid_access_token(&conn)?;
    let folder_id = resolve_pos_backups_folder_id(&access, &conn)?;
    let name = format!(
        "pos-backup-{}.db",
        Utc::now().format("%Y-%m-%d-%H%M%S")
    );
    let bytes = backup_db_to_vec()?;
    let id = upload_multipart(&access, &folder_id, &name, &bytes)?;
    Ok(format!(
        "Uploaded to Google Drive folder “{}” as “{}” (file id: {})",
        BACKUP_FOLDER_NAME, name, id
    ))
}
