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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![read_studio_file])
        .run(tauri::generate_context!())
        .expect("error while running CARRASCO STUDIO desktop application");
}
