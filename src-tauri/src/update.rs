//! 新しい版の通知。通知だけで、取得も実行もしない。
//!
//! `https://github.com/<repo>/releases/latest` がリダイレクトする先のURL（`.../releases/tag/<タグ>`）から
//! 最新リリースの版を読む。GitHub API は使わない。通信は OS 標準の curl を絶対パスで呼ぶだけ。
//! 親機と子機で版が違うとプロトコルの食い違いで結果報告が黙って捨てられる（CLAUDE.md）ので、
//! 両方の機器で更新するよう気づけることが目的。

use std::process::Command;

use serde::Serialize;

const REPO_URL: &str = "https://github.com/famibee/Lockstep";

#[cfg(target_os = "windows")]
const CURL: &str = r"C:\Windows\System32\curl.exe";
#[cfg(not(target_os = "windows"))]
const CURL: &str = "/usr/bin/curl";

#[derive(Serialize)]
pub struct NewVersion {
    pub latest: String,
    pub current: String,
    pub url: String,
}

/// `.../releases/tag/v1.2.3` から版（先頭の `v` を除く）を取り出す。リリースが無いときは None
fn tag_from_release_url(url: &str) -> Option<String> {
    let tag = url.trim().split_once("/releases/tag/")?.1.split(['/', '?', '#']).next()?;
    let tag = tag.strip_prefix('v').unwrap_or(tag);
    (!tag.is_empty()).then(|| tag.to_string())
}

fn parse(s: &str) -> (u64, u64, u64) {
    let mut p = s.trim().splitn(3, '.');
    let mut next = || p.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
    (next(), next(), next())
}

/// remote が current より厳密に新しいか。読めない成分は 0 扱い（誤って「新しい」と出さない側に倒す）
fn is_newer(remote: &str, current: &str) -> bool {
    parse(remote) > parse(current)
}

fn effective_url(url: &str) -> Result<String, String> {
    let mut cmd = Command::new(CURL);
    cmd.args(["-fsSL", "-o", if cfg!(windows) { "NUL" } else { "/dev/null" }, "-w", "%{url_effective}", url]);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!("curl が失敗した（{}）: {}", out.status, String::from_utf8_lossy(&out.stderr).trim()));
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// 最新リリースが今の版より新しければ返す。取得に失敗したら Err（画面は黙って無視してよい）
pub fn check(current: &str) -> Result<Option<NewVersion>, String> {
    let url = effective_url(&format!("{REPO_URL}/releases/latest"))?;
    Ok(tag_from_release_url(&url).filter(|l| is_newer(l, current)).map(|latest| NewVersion {
        latest,
        current: current.to_string(),
        url: format!("{REPO_URL}/releases/latest"),
    }))
}

/// リリースページだけを開く（任意のURLは開かない）
pub fn open_release_page() -> Result<(), String> {
    open(&format!("{REPO_URL}/releases/latest"))
}

#[cfg(target_os = "macos")]
fn open(url: &str) -> Result<(), String> {
    Command::new("/usr/bin/open").arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
fn open(url: &str) -> Result<(), String> {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::{PCWSTR, w};

    let file: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
    let r = unsafe { ShellExecuteW(None, w!("open"), PCWSTR(file.as_ptr()), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) };
    let code = r.0 as isize;
    if code > 32 { Ok(()) } else { Err(format!("URL を開けなかった（コード: {code}）")) }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn open(_: &str) -> Result<(), String> {
    Err("対象外プラットフォーム".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tag_is_read_with_or_without_v() {
        assert_eq!(tag_from_release_url("https://github.com/o/r/releases/tag/v0.2.0"), Some("0.2.0".into()));
        assert_eq!(tag_from_release_url("https://github.com/o/r/releases/tag/0.2.0?x=1"), Some("0.2.0".into()));
        assert_eq!(tag_from_release_url("https://github.com/o/r/releases"), None);
    }

    #[test]
    fn only_a_strictly_newer_version_counts() {
        assert!(is_newer("0.2.0", "0.1.9"));
        assert!(!is_newer("0.1.1", "0.1.1"));
        assert!(!is_newer("0.1.0", "0.1.1"));
        assert!(!is_newer("x.y.z", "0.1.1"));
    }
}
