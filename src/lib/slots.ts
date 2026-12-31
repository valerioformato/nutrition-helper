import { SlotType } from "./types";

/**
 * Shared meal-slot metadata (names and canonical order).
 * Kept in one place so Daily/Weekly views render slots identically.
 */
export const SLOT_DISPLAY_NAMES: Record<SlotType, string> = {
  [SlotType.Breakfast]: "Breakfast",
  [SlotType.MorningSnack]: "Morning Snack",
  [SlotType.Lunch]: "Lunch",
  [SlotType.AfternoonSnack]: "Afternoon Snack",
  [SlotType.Dinner]: "Dinner",
};

/** Slots in canonical top-to-bottom order. */
export const SLOT_ORDER: SlotType[] = [
  SlotType.Breakfast,
  SlotType.MorningSnack,
  SlotType.Lunch,
  SlotType.AfternoonSnack,
  SlotType.Dinner,
];

/** Human-readable name for a slot (falls back to the raw value). */
export function getSlotDisplayName(slot: SlotType): string {
  return SLOT_DISPLAY_NAMES[slot] ?? slot;
}