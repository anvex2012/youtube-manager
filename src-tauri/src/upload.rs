//! Invio diretto a YouTube con il protocollo resumable: a ogni interruzione si chiede
//! a YouTube quanti byte ha confermato e si riparte da lì.

use reqwest::{header, redirect, Client, Response, StatusCode, Url};
use std::{path::Path, time::Duration};
use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncSeekExt, SeekFrom},
};

/// Multiplo di 256 KiB, come richiesto da YouTube.
const CHUNK: u64 = 4 * 1024 * 1024;
const MAX_FAILURES: u32 = 10;

enum Step {
    Done(String),
    Offset(u64),
    Retry,
}

/// L'interfaccia può inviare file soltanto all'endpoint di upload di YouTube.
pub fn check_url(url: &str) -> Result<Url, String> {
    let u = Url::parse(url).map_err(|_| "Indirizzo di upload non valido.")?;
    let google = u.scheme() == "https"
        && u.host_str().is_some_and(|h| h.ends_with(".googleapis.com"))
        && u.path().starts_with("/upload/youtube/");
    let demo = cfg!(debug_assertions) && u.scheme() == "http" && u.host_str() == Some("localhost");
    if google || demo {
        Ok(u)
    } else {
        Err("Indirizzo di upload non consentito.".into())
    }
}

async fn interpret(res: Result<Response, reqwest::Error>) -> Result<Step, String> {
    let Ok(res) = res else { return Ok(Step::Retry) };
    let status = res.status();
    if status.is_success() {
        let Ok(body) = res.text().await else { return Ok(Step::Retry) };
        return serde_json::from_str::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| v["id"].as_str().map(|id| Step::Done(id.to_owned())))
            .ok_or_else(|| "YouTube non ha restituito l'identificativo del video.".into());
    }
    if status == StatusCode::PERMANENT_REDIRECT {
        // 308: "Range: bytes=0-N" indica l'ultimo byte confermato; se manca, nessuno.
        let next = res
            .headers()
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok()?.rsplit('-').next()?.parse::<u64>().ok())
            .map_or(0, |last| last + 1);
        return Ok(Step::Offset(next));
    }
    if status.is_server_error() || status == StatusCode::TOO_MANY_REQUESTS || status == StatusCode::REQUEST_TIMEOUT {
        return Ok(Step::Retry);
    }
    if status == StatusCode::NOT_FOUND || status == StatusCode::GONE {
        return Err("La sessione di upload è scaduta. Avvia di nuovo la pubblicazione.".into());
    }
    let body = res.text().await.unwrap_or_default();
    let detail = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| v["error"]["message"].as_str().map(str::to_owned))
        .unwrap_or_else(|| status.to_string());
    Err(format!("YouTube ha rifiutato il video: {detail}"))
}

pub async fn send(path: &Path, url: Url, retry_base: Duration, mut progress: impl FnMut(u64, u64)) -> Result<String, String> {
    let client = Client::builder()
        .redirect(redirect::Policy::none())
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| e.to_string())?;
    let mut file = File::open(path).await.map_err(|_| "Il file non è più leggibile.")?;
    let total = file.metadata().await.map_err(|e| e.to_string())?.len();
    // Si parte chiedendo lo stato: la stessa sessione può riprendere un invio fallito prima.
    let (mut offset, mut failures, mut ask) = (0u64, 0u32, true);

    loop {
        let request = if ask {
            client.put(url.clone()).header(header::CONTENT_RANGE, format!("bytes */{total}")).header(header::CONTENT_LENGTH, 0)
        } else {
            let len = CHUNK.min(total - offset);
            let mut chunk = vec![0; len as usize];
            file.seek(SeekFrom::Start(offset)).await.map_err(|e| e.to_string())?;
            file.read_exact(&mut chunk).await.map_err(|_| "Il file è cambiato durante l'invio.")?;
            client
                .put(url.clone())
                .header(header::CONTENT_RANGE, format!("bytes {offset}-{}/{total}", offset + len - 1))
                .body(chunk)
        };
        match interpret(request.send().await).await? {
            Step::Done(id) => {
                progress(total, total);
                return Ok(id);
            }
            Step::Offset(next) if next < total => {
                // Solo un avanzamento reale azzera i tentativi: evita cicli infiniti.
                if next > offset {
                    failures = 0;
                } else if !ask {
                    failures += 1;
                }
                offset = next;
                ask = false;
                progress(offset, total);
            }
            Step::Offset(_) | Step::Retry => {
                failures += 1;
                ask = true;
                tokio::time::sleep((retry_base * 2u32.pow(failures.min(5))).min(Duration::from_secs(30))).await;
            }
        }
        if failures >= MAX_FAILURES {
            return Err("Connessione assente troppo a lungo. Controlla la rete e riprova.".into());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tokio::{io::AsyncWriteExt, net::TcpListener};

    #[test]
    fn only_youtube_upload_urls() {
        assert!(check_url("https://www.googleapis.com/upload/youtube/v3/videos?upload_id=1").is_ok());
        for bad in [
            "https://evil.com/upload/youtube/v3",
            "https://googleapis.com.evil.com/upload/youtube/",
            "https://evilgoogleapis.com/upload/youtube/",
            "http://www.googleapis.com/upload/youtube/v3",
            "https://www.googleapis.com/drive/v3",
            "file:///etc/passwd",
        ] {
            assert!(check_url(bad).is_err(), "{bad}");
        }
    }

    /// Server che interrompe la connessione alla terza richiesta (stato, blocco, blocco), dopo averne salvato metà.
    async fn flaky_server(total: usize) -> (Url, Arc<Mutex<Vec<u8>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
        let store = Arc::new(Mutex::new(Vec::new()));
        let saved = store.clone();
        tokio::spawn(async move {
            let mut n = 0;
            loop {
                let (mut s, _) = listener.accept().await.unwrap();
                n += 1;
                let mut buf = Vec::new();
                let head = loop {
                    if let Some(p) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        break p + 4;
                    }
                    let mut t = [0; 4096];
                    let k = s.read(&mut t).await.unwrap();
                    buf.extend_from_slice(&t[..k]);
                };
                let headers = String::from_utf8_lossy(&buf[..head]).to_lowercase();
                let len: usize = headers.lines().find_map(|l| l.strip_prefix("content-length: ")?.trim().parse().ok()).unwrap_or(0);
                while buf.len() < head + len {
                    let mut t = vec![0; 65536];
                    let k = s.read(&mut t).await.unwrap();
                    buf.extend_from_slice(&t[..k]);
                }
                let body = &buf[head..];
                if n == 3 {
                    saved.lock().unwrap().extend_from_slice(&body[..body.len() / 2]);
                    continue; // connessione chiusa senza risposta
                }
                let have = {
                    let mut g = saved.lock().unwrap();
                    if len > 0 {
                        let start = headers.split("content-range: bytes ").nth(1).unwrap().split('-').next().unwrap().parse::<usize>().unwrap();
                        assert_eq!(start, g.len(), "riprende dal byte confermato");
                        g.extend_from_slice(body);
                    }
                    g.len()
                };
                let reply = if have == total {
                    "HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: 12\r\n\r\n{\"id\":\"abc\"}".to_string()
                } else if have == 0 {
                    "HTTP/1.1 308 Resume\r\nconnection: close\r\ncontent-length: 0\r\n\r\n".to_string()
                } else {
                    format!("HTTP/1.1 308 Resume\r\nconnection: close\r\nrange: bytes=0-{}\r\ncontent-length: 0\r\n\r\n", have - 1)
                };
                s.write_all(reply.as_bytes()).await.unwrap();
                s.shutdown().await.ok();
            }
        });
        (url, store)
    }

    #[tokio::test]
    async fn resumes_after_a_dropped_connection() {
        let data: Vec<u8> = (0..CHUNK as usize * 3 + 777).map(|i| (i % 251) as u8).collect();
        let path = std::env::temp_dir().join(format!("ytm-test-{}", std::process::id()));
        std::fs::write(&path, &data).unwrap();
        let (url, store) = flaky_server(data.len()).await;
        let mut last = 0;
        let id = send(&path, url, Duration::from_millis(1), |sent, _| last = sent).await;
        std::fs::remove_file(&path).unwrap();
        assert_eq!(id.as_deref(), Ok("abc"));
        assert_eq!(last, data.len() as u64);
        assert!(*store.lock().unwrap() == data, "contenuto identico");
    }

    #[tokio::test]
    async fn gives_up_when_offline() {
        let path = std::env::temp_dir().join(format!("ytm-offline-{}", std::process::id()));
        std::fs::write(&path, b"x").unwrap();
        let r = send(&path, Url::parse("http://127.0.0.1:1/").unwrap(), Duration::from_millis(1), |_, _| {}).await;
        std::fs::remove_file(&path).unwrap();
        assert!(r.unwrap_err().contains("Connessione assente"));
    }
}
