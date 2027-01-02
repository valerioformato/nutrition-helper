//! Web test harness — serves the frontend plus a JSON API that mirrors the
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

#[derive(Deserialize)]
struct GetEntryByIdArgs {
    id: i64,
}

#[derive(Deserialize)]
struct GetEntriesByDateArgs {
    date: String,
}

#[derive(Deserialize)]
struct GetEntriesByDateRangeArgs {
    start_date: String,
    end_date: String,
}

#[derive(Deserialize)]
struct GetEntryByDateAndSlotArgs {
    date: String,
    slot: SlotType,
}

#[derive(Deserialize)]
struct GetEntriesByCompletedArgs {
    completed: bool,
}

#[derive(Deserialize)]
struct GetEntriesByMealOptionArgs {
    meal_option_id: i64,
}

#[derive(Deserialize)]
struct GetRecentEntriesArgs {
    limit: i32,
}

#[derive(Deserialize)]
struct GetWeeklyUsageArgs {
    meal_option_id: i64,
    week: String,
}

#[derive(Deserialize)]
struct GetWeeklyTagUsageArgs {
    tag_id: i64,
    week: String,
}

#[derive(Deserialize)]
struct CreateEntryArgs {
    entry: CreateMealEntry,
}

#[derive(Deserialize)]
struct UpdateEntryArgs {
    id: i64,
    updates: UpdateMealEntry,
}

#[derive(Deserialize)]
struct DeleteEntryArgs {
    id: i64,
}

#[derive(Deserialize)]
struct ValidateEntryArgs {
    meal_option_id: i64,
    slot: SlotType,
    date: String,
}

#[derive(Deserialize)]
struct GetOptionByIdArgs {
    id: i64,
}

#[derive(Deserialize)]
struct GetOptionWithTagsArgs {
    id: i64,
}

#[derive(Deserialize)]
struct GetOptionsByTemplateArgs {
    template_id: i64,
}

#[derive(Deserialize)]
struct GetOptionsByTemplateWithTagsArgs {
    template_id: i64,
}

#[derive(Deserialize)]
struct SearchOptionsArgs {
    query: String,
}

#[derive(Deserialize)]
struct CreateOptionArgs {
    option: CreateMealOption,
}

#[derive(Deserialize)]
struct UpdateOptionArgs {
    id: i64,
    updates: UpdateMealOption,
}

#[derive(Deserialize)]
struct DeleteOptionArgs {
    id: i64,
}

#[derive(Deserialize)]
struct AddTagsToOptionArgs {
    option_id: i64,
    tag_ids: Vec<i64>,
}

#[derive(Deserialize)]
struct RemoveTagsFromOptionArgs {
    option_id: i64,
    tag_ids: Vec<i64>,
}

#[derive(Deserialize)]
struct SetOptionTagsArgs {
    option_id: i64,
    tag_ids: Vec<i64>,
}

#[derive(Deserialize)]
struct GetTemplateByIdArgs {
    id: i64,
}

#[derive(Deserialize)]
struct GetTemplatesByLocationArgs {
    location: LocationType,
}

#[derive(Deserialize)]
struct GetTemplatesBySlotArgs {
    slot: SlotType,
}

#[derive(Deserialize)]
struct SearchTemplatesArgs {
    query: String,
}

#[derive(Deserialize)]
struct CreateTemplateArgs {
    template: CreateMealTemplate,
}

#[derive(Deserialize)]
struct UpdateTemplateArgs {
    id: i64,
    updates: UpdateMealTemplate,
}

#[derive(Deserialize)]
struct DeleteTemplateArgs {
    id: i64,
}

#[derive(Deserialize)]
struct GetTagByIdArgs {
    id: i64,
}

#[derive(Deserialize)]
struct GetTagByNameArgs {
    name: String,
}

#[derive(Deserialize)]
struct GetTagsByCategoryArgs {
    category: TagCategory,
}

#[derive(Deserialize)]
struct GetTagChildrenArgs {
    parent_id: i64,
}

#[derive(Deserialize)]
struct CreateTagArgs {
    tag: CreateTag,
}

#[derive(Deserialize)]
struct UpdateTagArgs {
    id: i64,
    updates: UpdateTag,
}

#[derive(Deserialize)]
struct DeleteTagArgs {
    id: i64,
}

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
        "get_entry_by_id" => call!(body, GetEntryByIdArgs, |a: GetEntryByIdArgs| {
            get_entry_by_id_inner(pool, a.id)
        }),
        "get_entries_by_date" => call!(body, GetEntriesByDateArgs, |a: GetEntriesByDateArgs| {
            get_entries_by_date_inner(pool, a.date)
        }),
        "get_entries_by_date_range" => call!(
            body,
            GetEntriesByDateRangeArgs,
            |a: GetEntriesByDateRangeArgs| get_entries_by_date_range_inner(
                pool,
                a.start_date,
                a.end_date
            )
        ),
        "get_all_entries" => match get_all_entries_inner(pool).await {
            Ok(v) => serde_json::to_value(v).unwrap(),
            Err(e) => serde_json::to_value(e).unwrap(),
        },
        "get_entry_by_date_and_slot" => call!(
            body,
            GetEntryByDateAndSlotArgs,
            |a: GetEntryByDateAndSlotArgs| get_entry_by_date_and_slot_inner(pool, a.date, a.slot)
        ),
        "get_entries_by_completed" => call!(
            body,
            GetEntriesByCompletedArgs,
            |a: GetEntriesByCompletedArgs| get_entries_by_completed_inner(pool, a.completed)
        ),
        "get_entries_by_meal_option" => call!(
            body,
            GetEntriesByMealOptionArgs,
            |a: GetEntriesByMealOptionArgs| get_entries_by_meal_option_inner(
                pool,
                a.meal_option_id
            )
        ),
        "get_recent_entries" => call!(body, GetRecentEntriesArgs, |a: GetRecentEntriesArgs| {
            get_recent_entries_inner(pool, a.limit)
        }),
        "get_weekly_usage" => call!(body, GetWeeklyUsageArgs, |a: GetWeeklyUsageArgs| {
            get_weekly_usage_inner(pool, a.meal_option_id, a.week)
        }),
        "get_weekly_tag_usage" => call!(body, GetWeeklyTagUsageArgs, |a: GetWeeklyTagUsageArgs| {
            get_weekly_tag_usage_inner(pool, a.tag_id, a.week)
        }),
        "create_entry" => call!(body, CreateEntryArgs, |a: CreateEntryArgs| {
            create_entry_inner(pool, a.entry)
        }),
        "update_entry" => call!(body, UpdateEntryArgs, |a: UpdateEntryArgs| {
            update_entry_inner(pool, a.id, a.updates)
        }),
        "delete_entry" => call!(body, DeleteEntryArgs, |a: DeleteEntryArgs| {
            delete_entry_inner(pool, a.id)
        }),
        "validate_entry" => call!(body, ValidateEntryArgs, |a: ValidateEntryArgs| {
            validate_entry_inner(pool, a.meal_option_id, a.slot, a.date)
        }),
        "get_all_options" => match get_all_options_inner(pool).await {
            Ok(v) => serde_json::to_value(v).unwrap(),
            Err(e) => serde_json::to_value(e).unwrap(),
        },
        "get_option_by_id" => call!(body, GetOptionByIdArgs, |a: GetOptionByIdArgs| {
            get_option_by_id_inner(pool, a.id)
        }),
        "get_option_with_tags" => call!(body, GetOptionWithTagsArgs, |a: GetOptionWithTagsArgs| {
            get_option_with_tags_inner(pool, a.id)
        }),
        "get_options_by_template" => call!(
            body,
            GetOptionsByTemplateArgs,
            |a: GetOptionsByTemplateArgs| get_options_by_template_inner(pool, a.template_id)
        ),
        "get_options_by_template_with_tags" => call!(
            body,
            GetOptionsByTemplateWithTagsArgs,
            |a: GetOptionsByTemplateWithTagsArgs| get_options_by_template_with_tags_inner(
                pool,
                a.template_id
            )
        ),
        "search_options" => call!(body, SearchOptionsArgs, |a: SearchOptionsArgs| {
            search_options_inner(pool, a.query)
        }),
        "create_option" => call!(body, CreateOptionArgs, |a: CreateOptionArgs| {
            create_option_inner(pool, a.option)
        }),
        "update_option" => call!(body, UpdateOptionArgs, |a: UpdateOptionArgs| {
            update_option_inner(pool, a.id, a.updates)
        }),
        "delete_option" => call!(body, DeleteOptionArgs, |a: DeleteOptionArgs| {
            delete_option_inner(pool, a.id)
        }),
        "add_tags_to_option" => call!(body, AddTagsToOptionArgs, |a: AddTagsToOptionArgs| {
            add_tags_to_option_inner(pool, a.option_id, a.tag_ids)
        }),
        "remove_tags_from_option" => call!(
            body,
            RemoveTagsFromOptionArgs,
            |a: RemoveTagsFromOptionArgs| remove_tags_from_option_inner(
                pool,
                a.option_id,
                a.tag_ids
            )
        ),
        "set_option_tags" => call!(body, SetOptionTagsArgs, |a: SetOptionTagsArgs| {
            set_option_tags_inner(pool, a.option_id, a.tag_ids)
        }),
        "get_all_templates" => match get_all_templates_inner(pool).await {
            Ok(v) => serde_json::to_value(v).unwrap(),
            Err(e) => serde_json::to_value(e).unwrap(),
        },
        "get_template_by_id" => call!(body, GetTemplateByIdArgs, |a: GetTemplateByIdArgs| {
            get_template_by_id_inner(pool, a.id)
        }),
        "get_templates_by_location" => call!(
            body,
            GetTemplatesByLocationArgs,
            |a: GetTemplatesByLocationArgs| get_templates_by_location_inner(pool, a.location)
        ),
        "get_templates_by_slot" => {
            call!(body, GetTemplatesBySlotArgs, |a: GetTemplatesBySlotArgs| {
                get_templates_by_slot_inner(pool, a.slot)
            })
        }
        "search_templates" => call!(body, SearchTemplatesArgs, |a: SearchTemplatesArgs| {
            search_templates_inner(pool, a.query)
        }),
        "create_template" => call!(body, CreateTemplateArgs, |a: CreateTemplateArgs| {
            create_template_inner(pool, a.template)
        }),
        "update_template" => call!(body, UpdateTemplateArgs, |a: UpdateTemplateArgs| {
            update_template_inner(pool, a.id, a.updates)
        }),
        "delete_template" => call!(body, DeleteTemplateArgs, |a: DeleteTemplateArgs| {
            delete_template_inner(pool, a.id)
        }),
        "get_all_tags" => match get_all_tags_inner(pool).await {
            Ok(v) => serde_json::to_value(v).unwrap(),
            Err(e) => serde_json::to_value(e).unwrap(),
        },
        "get_tag_by_id" => call!(body, GetTagByIdArgs, |a: GetTagByIdArgs| {
            get_tag_by_id_inner(pool, a.id)
        }),
        "get_tag_by_name" => call!(body, GetTagByNameArgs, |a: GetTagByNameArgs| {
            get_tag_by_name_inner(pool, a.name)
        }),
        "get_tags_by_category" => call!(body, GetTagsByCategoryArgs, |a: GetTagsByCategoryArgs| {
            get_tags_by_category_inner(pool, a.category)
        }),
        "get_tag_children" => call!(body, GetTagChildrenArgs, |a: GetTagChildrenArgs| {
            get_tag_children_inner(pool, a.parent_id)
        }),
        "create_tag" => call!(body, CreateTagArgs, |a: CreateTagArgs| create_tag_inner(
            pool, a.tag
        )),
        "update_tag" => call!(body, UpdateTagArgs, |a: UpdateTagArgs| update_tag_inner(
            pool, a.id, a.updates
        )),
        "delete_tag" => call!(body, DeleteTagArgs, |a: DeleteTagArgs| delete_tag_inner(
            pool, a.id
        )),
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

async fn seed_demo_data(pool: &SqlitePool) {
    let existing = get_all_templates_inner(pool).await;
    if matches!(existing, Ok(ref t) if !t.is_empty()) {
        println!("demo data already present, skipping seed");
        return;
    }
    println!("seeding demo data...");

    // --- Tags (doctor's-plan domains) ---
    async fn tag(
        pool: &SqlitePool,
        name: &str,
        display: &str,
        weekly: Option<i32>,
        parent: Option<i64>,
    ) -> Option<i64> {
        match create_tag_inner(
            pool,
            CreateTag {
                name: name.to_string(),
                display_name: display.to_string(),
                category: TagCategory::Ingredient,
                weekly_suggestion: weekly,
                parent_tag_id: parent,
            },
        )
        .await
        {
            Ok(t) => Some(t.id),
            Err(e) => {
                eprintln!("seed tag {name}: {e}");
                None
            }
        }
    }
    let pasta = tag(pool, "pasta", "Pasta", None, None).await;
    let pasta_integrale = tag(pool, "pasta_integrale", "Pasta integrale", None, pasta).await;
    let pesce = tag(pool, "pesce", "Pesce", Some(2), None).await;
    let carne = tag(pool, "carne", "Carne", Some(3), None).await;
    let verdura = tag(pool, "verdura", "Verdura", None, None).await;
    let legumi = tag(pool, "legumi", "Legumi", Some(2), None).await;
    let uova = tag(pool, "uova", "Uova", None, None).await;

    // --- Templates ---
    async fn tmpl(pool: &SqlitePool, name: &str, slots: Vec<SlotType>) -> Option<i64> {
        match create_template_inner(
            pool,
            CreateMealTemplate {
                name: name.to_string(),
                description: None,
                compatible_slots: slots,
                location_type: LocationType::Home,
                weekly_limit: None,
            },
        )
        .await
        {
            Ok(t) => Some(t.id),
            Err(e) => {
                eprintln!("seed template {name}: {e}");
                None
            }
        }
    }
    let t_bread = tmpl(
        pool,
        "Pane con marmellata",
        vec![SlotType::Breakfast, SlotType::MorningSnack],
    )
    .await;
    let t_yogurt = tmpl(
        pool,
        "Yogurt e frutta",
        vec![SlotType::MorningSnack, SlotType::AfternoonSnack],
    )
    .await;
    let t_pasta = tmpl(
        pool,
        "Pasta al pomodoro",
        vec![SlotType::Lunch, SlotType::Dinner],
    )
    .await;
    let t_fish = tmpl(
        pool,
        "Pesce al forno",
        vec![SlotType::Lunch, SlotType::Dinner],
    )
    .await;
    let t_chicken = tmpl(
        pool,
        "Petto di pollo e insalata",
        vec![SlotType::Lunch, SlotType::Dinner],
    )
    .await;
    let t_eggs = tmpl(pool, "Uova e verdura", vec![SlotType::Breakfast]).await;
    let t_soup = tmpl(
        pool,
        "Zuppa di legumi",
        vec![SlotType::Lunch, SlotType::Dinner],
    )
    .await;

    // --- Options ---
    async fn opt(pool: &SqlitePool, template_id: i64, name: &str) -> Option<i64> {
        match create_option_inner(
            pool,
            CreateMealOption {
                template_id,
                name: name.to_string(),
                description: None,
                nutritional_notes: None,
            },
        )
        .await
        {
            Ok(o) => Some(o.id),
            Err(e) => {
                eprintln!("seed option {name}: {e}");
                None
            }
        }
    }
    async fn set_tags(pool: &SqlitePool, option_id: i64, tag_ids: Vec<Option<i64>>) {
        let ids: Vec<i64> = tag_ids.into_iter().flatten().collect();
        if ids.is_empty() {
            return;
        }
        if let Err(e) = set_option_tags_inner(pool, option_id, ids).await {
            eprintln!("seed set_option_tags {option_id}: {e}");
        }
    }

    let (o_ricotta, _o_philad) = if let Some(tid) = t_bread {
        (
            opt(&pool, tid, "ricotta").await,
            opt(&pool, tid, "philadelphia").await,
        )
    } else {
        (None, None)
    };
    let _o_yogurt_frutta = if let Some(tid) = t_yogurt {
        opt(&pool, tid, "yogurt greco e frutta").await
    } else {
        None
    };
    let (o_pasta_int, o_pesto) = if let Some(tid) = t_pasta {
        (
            opt(&pool, tid, "pasta integrale al pomodoro").await,
            opt(&pool, tid, "pasta al pesto").await,
        )
    } else {
        (None, None)
    };
    let (o_orata, o_salmone) = if let Some(tid) = t_fish {
        (
            opt(&pool, tid, "orata al forno").await,
            opt(&pool, tid, "salmone al forno").await,
        )
    } else {
        (None, None)
    };
    let (o_pollo_griglia, o_pollo_forno) = if let Some(tid) = t_chicken {
        (
            opt(&pool, tid, "pollo alla griglia").await,
            opt(&pool, tid, "pollo al forno").await,
        )
    } else {
        (None, None)
    };
    let (o_frittata, o_strapazzate) = if let Some(tid) = t_eggs {
        (
            opt(&pool, tid, "frittata").await,
            opt(&pool, tid, "uova strapazzate").await,
        )
    } else {
        (None, None)
    };
    let (o_minestrone, o_zuppa_legumi) = if let Some(tid) = t_soup {
        (
            opt(&pool, tid, "minestrone").await,
            opt(&pool, tid, "zuppa zucca e legumi").await,
        )
    } else {
        (None, None)
    };

    set_tags(
        &pool,
        o_pasta_int.unwrap_or(0),
        vec![pasta, pasta_integrale],
    )
    .await;
    set_tags(&pool, o_pesto.unwrap_or(0), vec![pasta]).await;
    set_tags(&pool, o_orata.unwrap_or(0), vec![pesce]).await;
    set_tags(&pool, o_salmone.unwrap_or(0), vec![pesce]).await;
    set_tags(&pool, o_pollo_griglia.unwrap_or(0), vec![carne, verdura]).await;
    set_tags(&pool, o_pollo_forno.unwrap_or(0), vec![carne, verdura]).await;
    set_tags(&pool, o_frittata.unwrap_or(0), vec![uova, verdura]).await;
    set_tags(&pool, o_strapazzate.unwrap_or(0), vec![uova]).await;
    set_tags(&pool, o_minestrone.unwrap_or(0), vec![legumi, verdura]).await;
    set_tags(&pool, o_zuppa_legumi.unwrap_or(0), vec![legumi]).await;

    // --- Entries across the current week (spans the 2026→2027 ISO boundary) ---
    let today = chrono::Local::now().date_naive();
    #[allow(clippy::too_many_arguments)]
    async fn entry(
        pool: &SqlitePool,
        today: chrono::NaiveDate,
        option_id: Option<i64>,
        day_offset: i64,
        slot: SlotType,
        completed: bool,
    ) {
        let Some(option_id) = option_id else { return };
        let Some(date) = today.checked_sub_signed(chrono::Duration::days(-day_offset)) else {
            return;
        };
        match create_entry_inner(
            pool,
            CreateMealEntry {
                meal_option_id: option_id,
                date,
                slot_type: slot,
                location: LocationType::Home,
                servings: Some(1.0),
                notes: None,
                completed: Some(completed),
            },
        )
        .await
        {
            Ok(_) => {}
            Err(e) => eprintln!("seed entry ({slot:?}, day {day_offset}): {e}"),
        }
    }

    entry(&pool, today, o_orata, -2, SlotType::Lunch, true).await;
    entry(&pool, today, o_pollo_griglia, -1, SlotType::Dinner, true).await;
    entry(&pool, today, o_frittata, 0, SlotType::Breakfast, true).await;
    entry(&pool, today, o_pasta_int, 0, SlotType::Lunch, true).await;
    entry(&pool, today, o_minestrone, 1, SlotType::Lunch, false).await;
    entry(&pool, today, o_ricotta, 2, SlotType::Breakfast, false).await;
    entry(&pool, today, o_salmone, 3, SlotType::Dinner, false).await;
    entry(&pool, today, o_pollo_forno, 4, SlotType::Lunch, false).await;

    println!("demo data seeded");
}

#[tokio::main]
async fn main() {
    let db_path =
        std::env::var("DATABASE_PATH").unwrap_or_else(|_| "/data/nutrition.db".to_string());
    let pool = nutrition_helper::db::initialize_database(PathBuf::from(&db_path))
        .await
        .expect("failed to initialize database");
    println!("database ready at {db_path}");

    if std::env::var("SEED_DEMO")
        .map(|v| v != "false")
        .unwrap_or(true)
    {
        seed_demo_data(&pool).await;
    }

    let static_dir = std::env::var("STATIC_DIR").unwrap_or_else(|_| "dist-web".to_string());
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
