#!/usr/bin/env python3
"""Maintenance tool: regenerate src-tauri/src/bin/web_harness.rs from the
Tauri command signatures. Run: python3 src-tauri/scripts/gen_web_harness.py
(from the repo root; paths are script-relative). The generated file is
committed; rerun this only when command signatures change.

IMPORTANT: after regenerating, run `cargo fmt --all` in src-tauri/ — the
template output is intentionally not rustfmt-formatted, and CI's fmt gate
will fail otherwise.

Parses the four command modules for `pub async fn NAME(args..., pool: State<...>) -> RET`
wrappers and emits:
  - one #[derive(Deserialize)] args struct per command (skipped for zero-arg commands)
  - the dispatch match arms calling NAME_inner(pool, ...)
"""
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))  # src-tauri/scripts -> repo root

FILES = [
    "src-tauri/src/commands/meal_entry_commands.rs",
    "src-tauri/src/commands/meal_option_commands.rs",
    "src-tauri/src/commands/meal_template_commands.rs",
    "src-tauri/src/commands/tag_commands.rs",
]


def skip(text, i):
    c = text[i]
    if c == '"':
        i += 1
        while i < len(text):
            if text[i] == "\\":
                i += 2
                continue
            if text[i] == '"':
                return i + 1
            i += 1
        return i
    if text.startswith("//", i):
        j = text.find("\n", i)
        return len(text) if j == -1 else j
    return i


def match_delim(text, open_idx, open_c, close_c):
    depth = 0
    i = open_idx
    while i < len(text):
        nxt = skip(text, i)
        if nxt != i:
            i = nxt
            continue
        c = text[i]
        if c == open_c:
            depth += 1
        elif c == close_c:
            depth -= 1
            if depth == 0:
                return i
        i += 1
    raise ValueError("unbalanced")


def split_top(args_text):
    parts, depth, cur = [], 0, []
    for c in args_text:
        if c in "([<":
            depth += 1
        elif c in ")]>":
            depth -= 1
        if c == "," and depth == 0:
            parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(c)
    tail = "".join(cur).strip()
    if tail:
        parts.append(tail)
    return parts


def pascal(snake):
    return "".join(w.capitalize() for w in snake.split("_"))


commands = []
for path in FILES:
    text = open(os.path.join(REPO, path)).read()
    idx = 0
    while True:
        m = text.find("#[tauri::command]", idx)
        if m == -1:
            break
        fm = re.compile(r"pub async fn (\w+)\(").search(text, m)
        name = fm.group(1)
        open_paren = fm.end() - 1
        close_paren = match_delim(text, open_paren, "(", ")")
        args_text = re.sub(r"//[^\n]*", "", text[open_paren + 1 : close_paren])
        args = split_top(args_text)
        other = [a for a in args if not a.strip().startswith("pool:")]
        # parse "name: type"
        parsed = []
        for a in other:
            nm, ty = a.split(":", 1)
            parsed.append((nm.strip(), ty.strip()))
        commands.append((name, parsed))
        idx = close_paren + 1

structs = []
arms = []
for name, params in commands:
    if params:
        structs.append(f"#[derive(Deserialize)]\nstruct {pascal(name)}Args {{\n" +
                       "".join(f"    {nm}: {ty},\n" for nm, ty in params) + "}")
        call_args = ", ".join([f"a.{nm}" for nm, _ in params])
        arms.append(f'        "{name}" => call!(body, {pascal(name)}Args, '
                    f'|a: {pascal(name)}Args| {name}_inner(pool, {call_args})),')
    else:
        arms.append(f'        "{name}" => match {name}_inner(pool).await {{\n'
                    f'            Ok(v) => serde_json::to_value(v).unwrap(),\n'
                    f'            Err(e) => serde_json::to_value(e).unwrap(),\n'
                    f'        }},')

TEMPLATE = '''//! Web test harness — serves the frontend plus a JSON API that mirrors the
//! Tauri commands, so the app can be exercised in a plain browser without a
//! desktop webview. NOT part of the shipped application (feature-gated `web`).
//!
//! Env: DATABASE_PATH (default /data/nutrition.db), STATIC_DIR (default
//! dist-web), PORT (default 3000), SEED_DEMO ("false" disables demo seeding).

use axum::extract::{Path, State};
use axum::routing::post;
use axum::{Json, Router};
use nutrition_helper::commands::*;
use nutrition_helper::models::*;
use nutrition_helper::ApiError;
use serde::Deserialize;
use serde_json::Value;
use sqlx::SqlitePool;
use std::path::PathBuf;
use tower_http::services::{ServeDir, ServeFile};

// ---------------------------------------------------------------------------
// Argument structs (one per command that takes arguments)
// ---------------------------------------------------------------------------

__STRUCTS__

fn err_json(msg: &str) -> Value {
    serde_json::to_value(ApiError::ValidationError(msg.to_string())).unwrap()
}

macro_rules! call {
    ($body:expr, $args_t:ty, $f:expr) => {
        match serde_json::from_value::<$args_t>($body) {
            Ok(a) => match ($f)(a).await {
                Ok(v) => serde_json::to_value(v).unwrap(),
                Err(e) => serde_json::to_value(e).unwrap(),
            },
            Err(e) => err_json(&format!("invalid arguments: {e}")),
        }
    };
}

/// Route a command name to the same plain function the Tauri wrapper calls.
async fn dispatch(pool: &SqlitePool, cmd: &str, body: Value) -> Value {
    match cmd {
__ARMS__
        other => err_json(&format!("unknown command: {other}")),
    }
}

async fn handle_api(
    State(pool): State<SqlitePool>,
    Path(cmd): Path<String>,
    body: axum::body::Bytes,
) -> Json<Value> {
    let parsed: Value = if body.is_empty() {
        serde_json::json!({})
    } else {
        match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(e) => return Json(err_json(&format!("invalid JSON body: {e}"))),
        }
    };
    Json(dispatch(&pool, &cmd, parsed).await)
}

// ---------------------------------------------------------------------------
// Demo seed data (doctor's-plan domain)
// ---------------------------------------------------------------------------

__SEED__

#[tokio::main]
async fn main() {
    let db_path = std::env::var("DATABASE_PATH")
        .unwrap_or_else(|_| "/data/nutrition.db".to_string());
    let pool = nutrition_helper::db::initialize_database(PathBuf::from(&db_path))
        .await
        .expect("failed to initialize database");
    println!("database ready at {db_path}");

    if std::env::var("SEED_DEMO").map(|v| v != "false").unwrap_or(true) {
        seed_demo_data(&pool).await;
    }

    let static_dir =
        std::env::var("STATIC_DIR").unwrap_or_else(|_| "dist-web".to_string());
    let index = PathBuf::from(&static_dir).join("index.html");
    let app = Router::new()
        .route("/api/{cmd}", post(handle_api))
        .fallback_service(ServeDir::new(static_dir).fallback(ServeFile::new(index)))
        .with_state(pool);

    let port: u16 = std::env::var("PORT")
        .unwrap_or_else(|_| "3000".to_string())
        .parse()
        .expect("invalid PORT");
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port))
        .await
        .expect("failed to bind");
    println!("web harness listening on 0.0.0.0:{port}");
    axum::serve(listener, app).await.expect("server error");
}
'''

out = TEMPLATE.replace("__STRUCTS__", "\n\n".join(structs)).replace("__ARMS__", "\n".join(arms))
# seed function lives in a snippet file (hand-written, stable across regenerations)
seed = open(os.path.join(HERE, "web_harness_seed.rs")).read().rstrip()
out = out.replace("__SEED__", seed)
out_path = os.path.join(REPO, "src-tauri", "src", "bin", "web_harness.rs")
open(out_path, "w").write(out)
print(f"generated {len(commands)} commands, {len(structs)} arg structs")
for name, params in commands:
    print(f"  {name}({', '.join(n for n, _ in params)})")