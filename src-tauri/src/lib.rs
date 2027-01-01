mod mp4;
mod session;
mod upload;

use serde::Serialize;
use std::{path::PathBuf, time::Duration};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use tokio::sync::{Mutex, Notify};

#[derive(Default)]
struct Uploads {
    running: Mutex<()>,
    cancel: Notify,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Probe {
    name: String,
    size: u64,
    mime: &'static str,
    width: u32,
    height: u32,
    duration_s: f64,
}

#[derive(Clone, Serialize)]
struct Progress {
    sent: u64,
    total: u64,
}

#[tauri::command(async)]
fn probe_video(app: AppHandle, path: PathBuf) -> Result<Probe, String> {
    let mime = match path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("mp4" | "m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        _ => return Err("Formato non supportato: usa un file MP4 o MOV.".into()),
    };
    let mut file = std::fs::File::open(&path).map_err(|_| "Impossibile leggere il file.")?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    let info = mp4::probe(&mut file).ok_or("Il file non è un video leggibile o è danneggiato.")?;
    // L'anteprima può leggere solo i file scelti dall'utente.
    app.asset_protocol_scope().allow_file(&path).map_err(|e| e.to_string())?;
    Ok(Probe {
        name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        size,
        mime,
        width: info.width,
        height: info.height,
        duration_s: info.duration_s,
    })
}

#[tauri::command]
async fn upload_video(
    state: State<'_, Uploads>,
    path: PathBuf,
    url: String,
    on_progress: Channel<Progress>,
) -> Result<String, String> {
    let url = upload::check_url(&url)?;
    let _running = state.running.try_lock().map_err(|_| "C'è già un upload in corso.")?;
    tokio::select! {
        r = upload::send(&path, url, Duration::from_secs(1), |sent, total| {
            let _ = on_progress.send(Progress { sent, total });
        }) => r,
        () = state.cancel.notified() => Err("Upload annullato.".into()),
    }
}

#[tauri::command]
fn cancel_upload(state: State<'_, Uploads>) {
    state.cancel.notify_waiters();
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Uploads::default())
        .invoke_handler(tauri::generate_handler![
            probe_video,
            upload_video,
            cancel_upload,
            session::session_get,
            session::session_set,
            session::session_clear
        ])
        .run(tauri::generate_context!())
        .expect("avvio dell'applicazione non riuscito");
}
