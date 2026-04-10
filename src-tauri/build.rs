use std::env;
use std::fs;
use std::path::Path;

fn main() {
    inject_app_release_version();
    tauri_build::build();
}

/// Always match `../package.json` so `cargo run` / IDE builds get the same version as `npm run tauri`.
fn inject_app_release_version() {
    let manifest_dir = env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR must be set");
    let pkg_path = Path::new(&manifest_dir).join("../package.json");
    let fallback = env::var("CARGO_PKG_VERSION").unwrap_or_default();

    let version = fs::read_to_string(&pkg_path)
        .ok()
        .and_then(|raw| {
            let v: serde_json::Value = serde_json::from_str(&raw).ok()?;
            v.get("version")
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
        })
        .unwrap_or(fallback);

    println!("cargo:rustc-env=APP_RELEASE_VERSION={version}");
    println!("cargo:rerun-if-changed={}", pkg_path.display());
    println!("cargo:rerun-if-changed=build.rs");
}
