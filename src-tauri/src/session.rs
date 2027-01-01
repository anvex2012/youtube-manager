//! Il token di sessione dell'app (non di Google) sta nel portachiavi del sistema:
//! Keychain su macOS, Gestione credenziali su Windows.

use keyring::{Entry, Error};

fn entry() -> Result<Entry, String> {
    Entry::new("com.youtubemanager.desktop", "session").map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn session_get() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command(async)]
pub fn session_set(token: String) -> Result<(), String> {
    entry()?.set_password(&token).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn session_clear() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
