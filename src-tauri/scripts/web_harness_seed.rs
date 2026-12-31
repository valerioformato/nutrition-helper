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
    let t_bread =
        tmpl(pool, "Pane con marmellata", vec![SlotType::Breakfast, SlotType::MorningSnack]).await;
    let t_yogurt =
        tmpl(pool, "Yogurt e frutta", vec![SlotType::MorningSnack, SlotType::AfternoonSnack]).await;
    let t_pasta = tmpl(pool, "Pasta al pomodoro", vec![SlotType::Lunch, SlotType::Dinner]).await;
    let t_fish = tmpl(pool, "Pesce al forno", vec![SlotType::Lunch, SlotType::Dinner]).await;
    let t_chicken =
        tmpl(pool, "Petto di pollo e insalata", vec![SlotType::Lunch, SlotType::Dinner]).await;
    let t_eggs = tmpl(pool, "Uova e verdura", vec![SlotType::Breakfast]).await;
    let t_soup = tmpl(pool, "Zuppa di legumi", vec![SlotType::Lunch, SlotType::Dinner]).await;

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
        (opt(&pool, tid, "orata al forno").await, opt(&pool, tid, "salmone al forno").await)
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

    set_tags(&pool, o_pasta_int.unwrap_or(0), vec![pasta, pasta_integrale]).await;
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
