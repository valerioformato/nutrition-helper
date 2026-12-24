-- Fix weekly usage views to use true ISO-8601 weeks (Mon-Sun)
--
-- The previous "fix" (20251117000002) shifted dates back 1 day before applying
-- strftime('%W'), based on the premise that SQLite's %W is Sunday-first.
-- That premise is wrong: %W is already Monday-first. The -1 day shift made
-- every Monday fall into the PREVIOUS week, so weekly-limit validation
-- undercounted meals logged on Mondays.
--
-- Additionally, %W and its calendar-year prefix do not match ISO-8601 week
-- numbering at year boundaries (e.g., 2027-01-01 belongs to ISO week
-- 2026-W53, and %W would report 2027-00). The backend's
-- ValidationService::get_week_string uses chrono's iso_week(), so the views
-- must produce ISO weeks to agree with it.
--
-- ISO-8601 algorithm used here (Thursday rule):
--   iso_weekday = ((%w + 6) % 7) + 1        -- Mon=1 .. Sun=7
--   thursday    = date + (4 - iso_weekday)  -- the Thursday of this Mon-Sun week
--   iso_year    = year(thursday)
--   iso_week    = (day_of_year(thursday) - 1) / 7 + 1
-- This matches chrono::NaiveDate::iso_week() exactly, including year boundaries.

DROP VIEW IF EXISTS weekly_meal_usage;
DROP VIEW IF EXISTS weekly_tag_usage;

CREATE VIEW IF NOT EXISTS weekly_meal_usage AS
SELECT
    meal_option_id,
    strftime('%Y-', thu) || printf('%02d', CAST((strftime('%j', thu) - 1) / 7 + 1 AS INTEGER)) as week,
    COUNT(*) as usage_count
FROM (
    SELECT
        meal_option_id,
        date(date, printf('%+d days', 4 - ((strftime('%w', date) + 6) % 7 + 1))) as thu
    FROM meal_entries
    WHERE completed = 1
)
GROUP BY meal_option_id, week;

CREATE VIEW IF NOT EXISTS weekly_tag_usage AS
SELECT
    t.id as tag_id,
    t.name as tag_name,
    strftime('%Y-', thu) || printf('%02d', CAST((strftime('%j', thu) - 1) / 7 + 1 AS INTEGER)) as week,
    COUNT(*) as usage_count
FROM (
    SELECT
        meal_option_id,
        date(date, printf('%+d days', 4 - ((strftime('%w', date) + 6) % 7 + 1))) as thu
    FROM meal_entries
    WHERE completed = 1
) me
JOIN meal_option_tags mot ON me.meal_option_id = mot.meal_option_id
JOIN tags t ON mot.tag_id = t.id
GROUP BY t.id, t.name, week;