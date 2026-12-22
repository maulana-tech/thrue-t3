//! `alloc(len) -> ptr`, then `scan(ptr, len) -> (ptr << 32 | len)`: JSON in, JSON out, through the module's memory.

use serde::Deserialize;
use serde_json::json;
use thrue_gateway::detect::RULES_VERSION;
use thrue_gateway::sec_guard::{parse_mode, scan_many};

#[derive(Deserialize)]
struct File {
    path: String,
    code: String,
}

#[derive(Deserialize)]
struct Input {
    files: Vec<File>,
    #[serde(default)]
    mode: Option<String>,
    #[serde(default)]
    terms: Vec<String>,
    #[serde(default)]
    ignore: Vec<String>,
}

fn run(input: &[u8]) -> serde_json::Value {
    let req: Input = match serde_json::from_slice(input) {
        Ok(r) => r,
        Err(_) => return json!({ "error": "invalid input" }),
    };
    let Some(mode) = parse_mode(req.mode.as_deref()) else {
        return json!({ "error": "mode must be secrets, pii, finance or all" });
    };
    let files: Vec<(String, String)> = req.files.into_iter().map(|f| (f.path, f.code)).collect();
    let out = scan_many(&files, mode, &req.terms, &req.ignore);
    json!({ "findings": out.findings, "truncated": out.truncated, "ignored": out.ignored, "rules_version": RULES_VERSION })
}

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    core::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr` and `len` come from `alloc` and the caller wrote `len` bytes there.
#[no_mangle]
pub unsafe extern "C" fn scan(ptr: *mut u8, len: usize) -> u64 {
    let input = Vec::from_raw_parts(ptr, len, len);
    let out = serde_json::to_vec(&run(&input))
        .unwrap_or_default()
        .into_boxed_slice();
    let (out_len, out_ptr) = (out.len() as u64, Box::into_raw(out) as *mut u8 as u64);
    (out_ptr << 32) | out_len
}

/// # Safety
/// `ptr` and `len` are a result of `scan`, freed once.
#[no_mangle]
pub unsafe extern "C" fn release(ptr: *mut u8, len: usize) {
    drop(Box::from_raw(core::ptr::slice_from_raw_parts_mut(ptr, len)));
}
