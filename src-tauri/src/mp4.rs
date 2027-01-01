//! Lettura minima di MP4/MOV: durata e dimensioni visibili, rotazione compresa.
//! Non dipende dai codec installati, quindi funziona allo stesso modo su Mac e Windows.

use std::io::{Read, Seek, SeekFrom};

#[derive(Debug, PartialEq)]
pub struct VideoInfo {
    pub width: u32,
    pub height: u32,
    pub duration_s: f64,
}

const MAX_MOOV: u64 = 128 * 1024 * 1024;

fn u32_at(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(b.get(at..at + 4)?.try_into().ok()?))
}

fn u64_at(b: &[u8], at: usize) -> Option<u64> {
    Some(u64::from_be_bytes(b.get(at..at + 8)?.try_into().ok()?))
}

/// Box figli: (tipo, contenuto).
fn boxes(mut b: &[u8]) -> Vec<([u8; 4], &[u8])> {
    let mut out = Vec::new();
    while b.len() >= 8 {
        let kind: [u8; 4] = b[4..8].try_into().unwrap();
        let (header, size) = match u32_at(b, 0) {
            Some(0) => (8, b.len()),
            Some(1) => match u64_at(b, 8).and_then(|s| usize::try_from(s).ok()) {
                Some(s) => (16, s),
                None => break,
            },
            Some(s) => (8, s as usize),
            None => break,
        };
        if size < header || size > b.len() {
            break;
        }
        out.push((kind, &b[header..size]));
        b = &b[size..];
    }
    out
}

fn child<'a>(b: &'a [u8], kind: &[u8; 4]) -> Option<&'a [u8]> {
    boxes(b).into_iter().find(|(k, _)| k == kind).map(|(_, c)| c)
}

fn read_moov<R: Read + Seek>(r: &mut R) -> Option<Vec<u8>> {
    let end = r.seek(SeekFrom::End(0)).ok()?;
    let mut pos = 0;
    while pos + 8 <= end {
        r.seek(SeekFrom::Start(pos)).ok()?;
        let mut h = [0u8; 16];
        r.read_exact(&mut h[..8]).ok()?;
        let (header, size) = match u32_at(&h, 0)? {
            0 => (8, end - pos),
            1 => {
                r.read_exact(&mut h[8..]).ok()?;
                (16, u64_at(&h, 8)?)
            }
            s => (8, u64::from(s)),
        };
        if size < header || size > end - pos {
            return None;
        }
        if &h[4..8] == b"moov" {
            if size > MAX_MOOV {
                return None;
            }
            let mut body = vec![0; (size - header) as usize];
            r.read_exact(&mut body).ok()?;
            return Some(body);
        }
        pos += size;
    }
    None
}

pub fn probe<R: Read + Seek>(r: &mut R) -> Option<VideoInfo> {
    let moov = read_moov(r)?;
    let mvhd = child(&moov, b"mvhd")?;
    let (scale, duration) = if *mvhd.first()? == 1 {
        (u32_at(mvhd, 20)?, u64_at(mvhd, 24)?)
    } else {
        (u32_at(mvhd, 12)?, u64::from(u32_at(mvhd, 16)?))
    };
    if scale == 0 {
        return None;
    }
    for (kind, trak) in boxes(&moov) {
        if &kind != b"trak" {
            continue;
        }
        let is_video = child(trak, b"mdia")
            .and_then(|m| child(m, b"hdlr"))
            .is_some_and(|h| h.get(8..12) == Some(b"vide"));
        if !is_video {
            continue;
        }
        let tkhd = child(trak, b"tkhd")?;
        let matrix = if *tkhd.first()? == 1 { 52 } else { 40 };
        let (a, d) = (u32_at(tkhd, matrix)?, u32_at(tkhd, matrix + 16)?);
        let (w, h) = (u32_at(tkhd, matrix + 36)? >> 16, u32_at(tkhd, matrix + 40)? >> 16);
        if w == 0 || h == 0 {
            continue;
        }
        // Diagonale nulla = rotazione di 90° o 270°, tipica dei video girati col telefono.
        let (width, height) = if a == 0 && d == 0 { (h, w) } else { (w, h) };
        return Some(VideoInfo { width, height, duration_s: duration as f64 / f64::from(scale) });
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn bx(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        [&(body.len() as u32 + 8).to_be_bytes()[..], kind, body].concat()
    }

    fn track(handler: &[u8; 4], w: u32, h: u32, rotated: bool) -> Vec<u8> {
        let mut tkhd = vec![0u8; 84];
        let m: [u32; 9] = if rotated {
            [0, 0x10000, 0, 0xFFFF0000, 0, 0, 0, 0, 0x40000000]
        } else {
            [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]
        };
        for (i, v) in m.iter().enumerate() {
            tkhd[40 + i * 4..44 + i * 4].copy_from_slice(&v.to_be_bytes());
        }
        tkhd[76..80].copy_from_slice(&(w << 16).to_be_bytes());
        tkhd[80..84].copy_from_slice(&(h << 16).to_be_bytes());
        let hdlr = [&[0u8; 8][..], handler, &[0; 12]].concat();
        bx(b"trak", &[bx(b"tkhd", &tkhd), bx(b"mdia", &bx(b"hdlr", &hdlr))].concat())
    }

    fn file(tracks: &[Vec<u8>]) -> Vec<u8> {
        let mut mvhd = vec![0u8; 100];
        mvhd[12..16].copy_from_slice(&600u32.to_be_bytes());
        mvhd[16..20].copy_from_slice(&25_500u32.to_be_bytes());
        let moov = bx(b"moov", &[bx(b"mvhd", &mvhd), tracks.concat()].concat());
        // moov in coda, come nei file dei telefoni
        [bx(b"ftyp", b"isom"), bx(b"mdat", &[0; 500]), moov].concat()
    }

    #[test]
    fn reads_size_and_duration_skipping_audio() {
        let f = file(&[track(b"soun", 0, 0, false), track(b"vide", 1080, 1920, false)]);
        assert_eq!(probe(&mut Cursor::new(f)), Some(VideoInfo { width: 1080, height: 1920, duration_s: 42.5 }));
    }

    #[test]
    fn rotated_phone_video_is_vertical() {
        let v = probe(&mut Cursor::new(file(&[track(b"vide", 1920, 1080, true)]))).unwrap();
        assert_eq!((v.width, v.height), (1080, 1920));
    }

    #[test]
    fn rejects_garbage_and_truncated_files() {
        assert_eq!(probe(&mut Cursor::new(b"non sono un video, davvero".to_vec())), None);
        assert_eq!(probe(&mut Cursor::new(Vec::new())), None);
        let f = file(&[track(b"vide", 1080, 1920, false)]);
        for cut in 0..f.len() {
            assert_eq!(probe(&mut Cursor::new(f[..cut].to_vec())), None);
        }
    }
}
