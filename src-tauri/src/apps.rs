//! The launcher's own commands: list each app's releases, read what is installed (Windows registry),
//! download and verify an installer, run it, start an installed app and uninstall it.
//!
//! The pure parts (release parsing, checksum lookup, name checks) come from `updater-core`, the same
//! crate the in-app updater uses. Only GitHub downloads are accepted, and every installer is checked
//! against the release's SHA256SUMS.txt before it can run.

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;
use updater_core::{expected_sum, from_gh, parse_atom, valid_installer_name, GhRelease, Release};

/// Arguments for a Tauri NSIS installer: passive (progress window only, no questions).
const INSTALL_ARGS: &[&str] = &["/P"];
const CACHE_TTL: Duration = Duration::from_secs(600);

static CACHE: Mutex<Option<HashMap<String, (Instant, Vec<Release>)>>> = Mutex::new(None);
/// Ids of downloads the user cancelled. The download loop checks it between chunks.
static CANCELLED: Mutex<Option<HashSet<String>>> = Mutex::new(None);

fn client(connect: u64, total: Option<u64>) -> Result<reqwest::Client, String> {
    let mut b = reqwest::Client::builder()
        .user_agent(concat!("uni-launcher/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(connect));
    if let Some(t) = total {
        b = b.timeout(Duration::from_secs(t));
    }
    b.build().map_err(describe)
}

/// Same wording as the updater, so the UI's `classify` understands both.
fn describe(e: reqwest::Error) -> String {
    let mut msg = e.to_string();
    let mut src: Option<&dyn std::error::Error> = std::error::Error::source(&e);
    while let Some(s) = src {
        msg.push_str(" | ");
        msg.push_str(&s.to_string());
        src = s.source();
    }
    if e.is_timeout() {
        format!("timed out: {msg}")
    } else if let Some(st) = e.status() {
        match st.as_u16() {
            403 | 429 => format!("403 rate limit: {msg}"),
            404 => format!("404 not found: {msg}"),
            _ => msg,
        }
    } else {
        msg
    }
}

/// "owner/name" with safe characters only, so it can be put in a URL.
fn valid_repo(repo: &str) -> bool {
    let mut parts = repo.split('/');
    let ok = |s: Option<&str>| s.is_some_and(|s| !s.is_empty() && s != "." && s != ".." && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)));
    ok(parts.next()) && ok(parts.next()) && parts.next().is_none()
}

/// A folder-safe id (catalog ids are short ASCII words).
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn github_url(url: &str) -> bool {
    url.starts_with("https://github.com/") || url.starts_with("https://objects.githubusercontent.com/") || url.starts_with("https://release-assets.githubusercontent.com/")
}

async fn get_json<T: for<'de> Deserialize<'de>>(c: &reqwest::Client, url: &str) -> Result<T, String> {
    c.get(url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(describe)?
        .error_for_status()
        .map_err(describe)?
        .json::<T>()
        .await
        .map_err(describe)
}

async fn from_api(c: &reqwest::Client, repo: &str) -> Result<Vec<Release>, String> {
    let list: Vec<GhRelease> = get_json(c, &format!("https://api.github.com/repos/{repo}/releases?per_page=10")).await?;
    Ok(list.into_iter().filter(|r| !r.draft).map(from_gh).collect())
}

async fn from_atom(c: &reqwest::Client, repo: &str, product: &str) -> Result<Vec<Release>, String> {
    let xml = c
        .get(format!("https://github.com/{repo}/releases.atom"))
        .send()
        .await
        .map_err(describe)?
        .error_for_status()
        .map_err(describe)?
        .text()
        .await
        .map_err(describe)?;
    Ok(parse_atom(product, &xml, repo))
}

/// Releases of one app, newest first as GitHub lists them. Cached for ten minutes per repository.
/// Falls back to the Atom feed when the API is rate-limited (60 requests an hour without a token).
#[tauri::command]
pub async fn app_releases(repo: String, product: String, force: bool) -> Result<Vec<Release>, String> {
    if !valid_repo(&repo) {
        return Err("invalid repository".into());
    }
    if !force {
        if let Some((at, list)) = CACHE.lock().unwrap().as_ref().and_then(|m| m.get(&repo)) {
            if at.elapsed() < CACHE_TTL {
                return Ok(list.clone());
            }
        }
    }
    let c = client(12, Some(25))?;
    let list = match from_api(&c, &repo).await {
        Ok(l) => l,
        Err(api_err) => from_atom(&c, &repo, &product).await.map_err(|atom_err| format!("{api_err} || atom: {atom_err}"))?,
    };
    CACHE.lock().unwrap().get_or_insert_with(HashMap::new).insert(repo, (Instant::now(), list.clone()));
    Ok(list)
}

/// Fetch a remote catalog (JSON text). Only raw.githubusercontent.com and github.com are allowed.
#[tauri::command]
pub async fn fetch_catalog(url: String) -> Result<String, String> {
    if !url.starts_with("https://raw.githubusercontent.com/") && !url.starts_with("https://github.com/") {
        return Err("blocked: catalog must come from GitHub".into());
    }
    let c = client(10, Some(20))?;
    c.get(url).send().await.map_err(describe)?.error_for_status().map_err(describe)?.text().await.map_err(describe)
}

fn downloads_dir(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("downloads").join(id);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[tauri::command]
pub fn downloads_folder(app: AppHandle) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

#[derive(Serialize, Clone)]
struct Progress {
    id: String,
    received: u64,
    total: u64,
    phase: &'static str,
}

fn take_cancel(id: &str) -> bool {
    CANCELLED.lock().unwrap().as_mut().is_some_and(|s| s.remove(id))
}

#[tauri::command]
pub fn cancel_download(id: String) {
    CANCELLED.lock().unwrap().get_or_insert_with(HashSet::new).insert(id);
}

/// Download an installer for app `id`, then check its SHA-256 against SHA256SUMS.txt. A mismatch or a
/// cancel deletes the file. Progress goes out as "app-progress" events carrying the id.
#[tauri::command]
pub async fn download_app(app: AppHandle, id: String, url: String, sums_url: Option<String>, file_name: String) -> Result<String, String> {
    if !valid_id(&id) {
        return Err("invalid app id".into());
    }
    if !valid_installer_name(&file_name) {
        return Err("invalid installer name".into());
    }
    if !github_url(&url) {
        return Err("blocked: download must come from github.com".into());
    }
    let sums_url = sums_url.ok_or("damaged download: no SHA256SUMS.txt in the release")?;
    if !github_url(&sums_url) {
        return Err("blocked: checksums must come from github.com".into());
    }
    take_cancel(&id);
    let c = client(15, None)?;
    let path = downloads_dir(&app, &id)?.join(&file_name);

    // A file verified earlier is used again instead of downloading it twice.
    let sums = c.get(&sums_url).send().await.map_err(describe)?.error_for_status().map_err(describe)?.text().await.map_err(describe)?;
    let expected = expected_sum(&sums, &file_name).ok_or("damaged download: the installer is not listed in SHA256SUMS.txt")?;
    if path.is_file() {
        if let Ok(bytes) = tokio::fs::read(&path).await {
            if hex::encode(Sha256::digest(&bytes)) == expected {
                let n = bytes.len() as u64;
                let _ = app.emit("app-progress", Progress { id: id.clone(), received: n, total: n, phase: "verifying" });
                return Ok(file_name);
            }
        }
    }

    let resp = c.get(&url).send().await.map_err(describe)?.error_for_status().map_err(describe)?;
    let total = resp.content_length().unwrap_or(0);
    let mut file = tokio::fs::File::create(&path).await.map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    let mut last = Instant::now();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if take_cancel(&id) {
            drop(file);
            let _ = std::fs::remove_file(&path);
            return Err("download cancelled".into());
        }
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => {
                drop(file);
                let _ = std::fs::remove_file(&path);
                return Err(describe(e));
            }
        };
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        received += chunk.len() as u64;
        if last.elapsed() > Duration::from_millis(120) {
            let _ = app.emit("app-progress", Progress { id: id.clone(), received, total, phase: "downloading" });
            last = Instant::now();
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    let _ = app.emit("app-progress", Progress { id: id.clone(), received, total: total.max(received), phase: "verifying" });

    let actual = hex::encode(hasher.finalize());
    if actual == expected {
        Ok(file_name)
    } else {
        let _ = std::fs::remove_file(&path);
        Err(format!("damaged download: SHA-256 mismatch (got {actual})"))
    }
}

/// Run a verified installer and wait for it to finish, so the UI can refresh the installed list.
/// Returns false when the installer was started but could not be waited for (elevation prompt).
#[tauri::command]
pub async fn install_app(app: AppHandle, id: String, file_name: String) -> Result<bool, String> {
    if !valid_id(&id) || !valid_installer_name(&file_name) {
        return Err("invalid installer name".into());
    }
    let path = downloads_dir(&app, &id)?.join(&file_name);
    if !path.is_file() {
        return Err("installer not found".into());
    }
    let args: Vec<String> = INSTALL_ARGS.iter().map(|s| s.to_string()).collect();
    run_and_wait(path, args).await
}

/// What the registry says about one installed app.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    pub product: String,
    pub version: String,
    pub location: String,
    pub exe: String,
    pub uninstall: String,
}

/// Installed versions of the given product names (the `productName` of each app's tauri.conf.json).
#[tauri::command]
pub fn installed_apps(products: Vec<String>) -> Vec<Installed> {
    let wanted: HashSet<String> = products.iter().map(|p| p.to_lowercase()).collect();
    registry::uninstall_entries().into_iter().filter(|e| wanted.contains(&e.product.to_lowercase())).collect()
}

fn find_installed(product: &str) -> Result<Installed, String> {
    registry::uninstall_entries()
        .into_iter()
        .find(|e| e.product.eq_ignore_ascii_case(product))
        .ok_or_else(|| "not installed".to_string())
}

/// Start an installed app. The program path comes from the registry, never from the UI.
#[tauri::command]
pub fn launch_app(product: String) -> Result<(), String> {
    let e = find_installed(&product)?;
    let exe = main_exe(&e).ok_or("program not found")?;
    let mut cmd = std::process::Command::new(&exe);
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    detach(&mut cmd);
    cmd.spawn().map(|_| ()).map_err(|e| format!("could not start the app: {e}"))
}

/// Run the app's own uninstaller and wait for it.
#[tauri::command]
pub async fn uninstall_app(product: String) -> Result<bool, String> {
    let e = find_installed(&product)?;
    let (exe, args) = split_command(&e.uninstall).ok_or("no uninstaller")?;
    if !exe.is_file() {
        return Err("uninstaller not found".into());
    }
    run_and_wait(exe, args).await
}

/// Folder of an installed app, for "show in folder".
#[tauri::command]
pub fn app_location(product: String) -> Result<String, String> {
    let e = find_installed(&product)?;
    let exe = main_exe(&e).ok_or("program not found")?;
    Ok(exe.to_string_lossy().into_owned())
}

/// The program to start: DisplayIcon (Tauri points it at the main exe), else `<location>\<product>.exe`.
fn main_exe(e: &Installed) -> Option<PathBuf> {
    let from_icon = icon_path(&e.exe).filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) && p.is_file());
    from_icon.or_else(|| {
        let p = Path::new(e.location.trim_matches('"')).join(format!("{}.exe", e.product));
        p.is_file().then_some(p)
    })
}

/// `"C:\x\app.exe",0` → `C:\x\app.exe`.
pub fn icon_path(s: &str) -> Option<PathBuf> {
    let s = s.trim();
    if s.is_empty() {
        return None;
    }
    let s = match s.rfind(',') {
        Some(i) if s[i + 1..].trim().parse::<i32>().is_ok() => &s[..i],
        _ => s,
    };
    let s = s.trim().trim_matches('"');
    (!s.is_empty()).then(|| PathBuf::from(s))
}

/// Split an UninstallString into program and arguments. Handles `"C:\a b\u.exe" /S` and `C:\a\u.exe /S`.
pub fn split_command(s: &str) -> Option<(PathBuf, Vec<String>)> {
    let s = s.trim();
    if s.is_empty() {
        return None;
    }
    let (exe, rest) = if let Some(r) = s.strip_prefix('"') {
        let end = r.find('"')?;
        (&r[..end], &r[end + 1..])
    } else {
        // Unquoted: the program ends at ".exe".
        let lower = s.to_lowercase();
        let end = lower.find(".exe").map(|i| i + 4).unwrap_or(s.len());
        (&s[..end], &s[end..])
    };
    let args = rest.split_whitespace().map(|a| a.to_string()).collect();
    Some((PathBuf::from(exe), args))
}

#[cfg(windows)]
fn detach(cmd: &mut std::process::Command) {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
}

#[cfg(not(windows))]
fn detach(_cmd: &mut std::process::Command) {}

/// Start a program and wait for it. If Windows says it needs elevation (error 740), start it through
/// the shell instead, which shows the normal UAC prompt; then it cannot be waited for, so false is returned.
async fn run_and_wait(path: PathBuf, args: Vec<String>) -> Result<bool, String> {
    let mut last = String::new();
    // Antivirus can briefly lock a file that was just written, so a few attempts are made.
    for attempt in 0..4 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(700)).await;
        }
        let p = path.clone();
        let a = args.clone();
        let res = tokio::task::spawn_blocking(move || std::process::Command::new(&p).args(&a).status())
            .await
            .map_err(|e| e.to_string())?;
        match res {
            Ok(st) if st.success() => return Ok(true),
            Ok(st) => {
                return Err(match st.code() {
                    Some(1) | Some(2) => "install cancelled".into(),
                    c => format!("installer exited with code {}", c.unwrap_or(-1)),
                })
            }
            Err(e) if e.raw_os_error() == Some(740) => return shell_open(&path, &args.join(" ")).map(|_| false),
            Err(e) => last = e.to_string(),
        }
    }
    Err(format!("could not start the installer: {last}"))
}

#[cfg(windows)]
fn shell_open(path: &Path, args: &str) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let file = HSTRING::from(path.as_os_str());
    let params = HSTRING::from(args);
    let dir = HSTRING::from(path.parent().map(|p| p.as_os_str()).unwrap_or_default());
    let code = unsafe { ShellExecuteW(None, &HSTRING::from("open"), &file, &params, &dir, SW_SHOWNORMAL) }.0 as isize;
    if code > 32 {
        return Ok(());
    }
    let os = std::io::Error::last_os_error();
    if os.raw_os_error() == Some(1223) {
        return Err("install cancelled".into());
    }
    Err(format!("could not start the installer: code {code}: {os}"))
}

#[cfg(not(windows))]
fn shell_open(path: &Path, args: &str) -> Result<(), String> {
    std::process::Command::new(path).args(args.split_whitespace()).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(windows)]
mod registry {
    use super::Installed;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
    use winreg::RegKey;

    const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";

    /// Every entry of "Apps & features": the current user first (Tauri's default install mode), then the machine.
    pub fn uninstall_entries() -> Vec<Installed> {
        let mut out = vec![];
        let roots = [
            (HKEY_CURRENT_USER, KEY_READ),
            (HKEY_LOCAL_MACHINE, KEY_READ | KEY_WOW64_64KEY),
            (HKEY_LOCAL_MACHINE, KEY_READ | KEY_WOW64_32KEY),
        ];
        for (hive, flags) in roots {
            let Ok(key) = RegKey::predef(hive).open_subkey_with_flags(UNINSTALL, flags) else { continue };
            for name in key.enum_keys().flatten() {
                let Ok(sub) = key.open_subkey_with_flags(&name, flags) else { continue };
                let get = |v: &str| sub.get_value::<String, _>(v).unwrap_or_default();
                let product = get("DisplayName");
                if product.is_empty() {
                    continue;
                }
                out.push(Installed {
                    product,
                    version: get("DisplayVersion"),
                    location: get("InstallLocation"),
                    exe: get("DisplayIcon"),
                    uninstall: get("UninstallString"),
                });
            }
        }
        out
    }
}

#[cfg(not(windows))]
mod registry {
    use super::Installed;
    /// Installing is Windows-only. Elsewhere nothing is reported as installed.
    pub fn uninstall_entries() -> Vec<Installed> {
        vec![]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repo_names() {
        assert!(valid_repo("UniToolApp/UniArchive"));
        assert!(valid_repo("a-b/c_d.e"));
        assert!(!valid_repo("a/b/c"));
        assert!(!valid_repo("a"));
        assert!(!valid_repo("../x"));
        assert!(!valid_repo("a/b?x=1"));
    }

    #[test]
    fn ids() {
        assert!(valid_id("uniarchive"));
        assert!(!valid_id("../x"));
        assert!(!valid_id(""));
    }

    #[test]
    fn github_urls_only() {
        assert!(github_url("https://github.com/o/r/releases/download/v1/x.exe"));
        assert!(!github_url("http://github.com/x"));
        assert!(!github_url("https://github.com.evil.io/x"));
        assert!(!github_url("https://example.com/x.exe"));
    }

    #[test]
    fn icon_paths() {
        assert_eq!(icon_path(r#""C:\a b\App.exe",0"#), Some(PathBuf::from(r"C:\a b\App.exe")));
        assert_eq!(icon_path(r"C:\a\App.exe"), Some(PathBuf::from(r"C:\a\App.exe")));
        assert_eq!(icon_path(""), None);
    }

    /// Run in CI only (`cargo test -- --ignored live_update_check`): a real HTTPS check of one org app.
    #[tokio::test]
    #[ignore]
    async fn live_update_check() {
        let list = app_releases("UniToolApp/UniArchive".into(), "UniArchive".into(), true).await.expect("release check failed");
        assert!(!list.is_empty(), "no releases found");
    }

    #[test]
    fn uninstall_commands() {
        let (exe, args) = split_command(r#""C:\Program Files\App\uninstall.exe" /S"#).unwrap();
        assert_eq!(exe, PathBuf::from(r"C:\Program Files\App\uninstall.exe"));
        assert_eq!(args, vec!["/S"]);
        let (exe, args) = split_command(r"C:\App\uninstall.exe").unwrap();
        assert_eq!(exe, PathBuf::from(r"C:\App\uninstall.exe"));
        assert!(args.is_empty());
        assert!(split_command("").is_none());
    }
}
