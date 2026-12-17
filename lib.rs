use std::fs;
use std::path::Path;

const MAX_STUDIO_FILE_BYTES: u64 = 150 * 1024 * 1024; // 150 MB safety cap

fn is_allowed_studio_extension(path: &Path) -> bool {
    let lower_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if lower_name.ends_with(".carrasco.json") || lower_name.ends_with(".carrasco") {
        return true;
    }

    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("wav" | "mp3" | "m4a" | "aac" | "ogg" | "flac" | "mid" | "midi")
    )
}

#[tauri::command]
fn read_studio_file(path: String) -> Result<Vec<u8>, String> {
    let target = Path::new(&path);
    if !is_allowed_studio_extension(target) {
        return Err("Unsupported file type. Allowed: WAV, MP3, M4A, AAC, OGG, FLAC, MID, MIDI, .carrasco.json".to_string());
    }
    let meta = fs::metadata(target).map_err(|e| format!("Cannot read file metadata: {e}"))?;
    if !meta.is_file() {
        return Err("Dropped path is not a regular file.".to_string());
    }
    if meta.len() > MAX_STUDIO_FILE_BYTES {
        return Err("File exceeds 150 MB studio import limit.".to_string());
    }
    fs::read(target).map_err(|e| format!("Failed to read file: {e}"))
}

/// Folders where Windows installers put VST3 plugins.
fn vst3_dirs() -> Vec<std::path::PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(windows) {
        if let Some(common) = std::env::var_os("CommonProgramFiles") {
            dirs.push(Path::new(&common).join("VST3"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            dirs.push(Path::new(&local).join("Programs").join("Common").join("VST3"));
        }
    }
    dirs
}

/// A `.vst3` entry (file or bundle folder) is a plugin; other folders are searched.
fn collect_vst3(dir: &Path, depth: u8, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().map_or(false, |e| e.eq_ignore_ascii_case("vst3")) {
            out.push(path.to_string_lossy().into_owned());
        } else if depth < 4 && entry.file_type().map_or(false, |t| t.is_dir()) {
            collect_vst3(&path, depth + 1, out);
        }
    }
}

/// Lists installed plugins only; nothing is loaded or executed.
#[tauri::command]
fn list_vst3_plugins() -> Vec<String> {
    let mut found = Vec::new();
    for dir in vst3_dirs() {
        collect_vst3(&dir, 0, &mut found);
    }
    found
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![read_studio_file, list_vst3_plugins])
        .run(tauri::generate_context!())
        .expect("error while running CARRASCO STUDIO desktop application");
}
