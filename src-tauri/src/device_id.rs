//! Stable per-machine identifier for license binding (survives app reinstall if OS install is unchanged).
//! Windows: prefers `MachineGuid` from the registry. Other platforms: hashed fallback material.

use sha2::{Digest, Sha256};
use std::sync::OnceLock;

static DEVICE_ID_CACHE: OnceLock<String> = OnceLock::new();

/// Public hex string sent to your license API as `device_id` / `device_fingerprint`.
pub fn stable_device_id() -> String {
    DEVICE_ID_CACHE
        .get_or_init(compute_device_id)
        .clone()
}

fn compute_device_id() -> String {
    #[cfg(windows)]
    {
        if let Some(raw) = windows_machine_guid() {
            return hash_material(raw.trim().as_bytes());
        }
    }
    let mut buf: Vec<u8> = Vec::new();
    if let Ok(h) = std::env::var("COMPUTERNAME") {
        buf.extend_from_slice(h.as_bytes());
    }
    if let Ok(u) = std::env::var("USERNAME") {
        buf.extend_from_slice(u.as_bytes());
    }
    buf.extend_from_slice(b"|pos-device-fallback-v1");
    hash_material(&buf)
}

fn hash_material(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    h.update(b"|pos-stable-device-v1");
    format!("{:x}", h.finalize())
}

#[cfg(windows)]
fn windows_machine_guid() -> Option<String> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key = hklm.open_subkey("SOFTWARE\\Microsoft\\Cryptography").ok()?;
    key.get_value::<String, _>("MachineGuid").ok()
}
