//! Launcher backend. Pure logic lives in `updater-core`; the launcher's own update commands are in
//! `updates.rs`, and installing, opening and removing the organisation's apps is in `apps.rs`.
pub mod apps;
pub mod updates;

use std::path::PathBuf;

/// Documents/<exportFolder>. Keep the folder name equal to `exportFolder` in src/app.config.ts.
pub fn export_dir() -> Result<PathBuf, String> {
    let dir = dirs::document_dir().ok_or("no Documents folder")?.join("UniLauncher");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Strip characters Windows does not allow in file names. Keeps Arabic letters.
pub fn sanitize_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '-' } else { c })
        .collect();
    let clean = clean.trim().trim_matches('.').trim().to_string();
    if clean.is_empty() { "export".into() } else { clean }
}

/// Save bytes from the browser (`saveExport` in SHARED-SYSTEMS/native.ts). Names are made unique.
#[tauri::command]
async fn save_export(name: String, data: Vec<u8>) -> Result<String, String> {
    let dir = export_dir()?;
    let name = sanitize_name(&name);
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (name[..i].to_string(), name[i..].to_string()),
        _ => (name.clone(), String::new()),
    };
    let mut path = dir.join(&name);
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    tokio::fs::write(&path, data).await.map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            save_export,
            updates::check_updates,
            updates::download_update,
            updates::install_update,
            updates::updates_folder,
            apps::app_releases,
            apps::fetch_catalog,
            apps::installed_apps,
            apps::download_app,
            apps::cancel_download,
            apps::downloads_folder,
            apps::install_app,
            apps::launch_app,
            apps::uninstall_app,
            apps::app_location
        ])
        .run(tauri::generate_context!())
        .expect("error while running Uni Launcher");
}

#[cfg(test)]
mod tests {
    use super::sanitize_name;

    #[test]
    fn keeps_arabic_names() {
        assert_eq!(sanitize_name("سجل-2026-01-01.csv"), "سجل-2026-01-01.csv");
        assert_eq!(sanitize_name("a/b:c?.json"), "a-b-c-.json");
        assert_eq!(sanitize_name("  .. "), "export");
    }
}
