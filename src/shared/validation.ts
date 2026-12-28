import { isValidDateString } from "./date";
import type { LogType } from "./types";

export const SUBJECT_MAX_LENGTH = 80;
export const TOPIC_NAME_MAX_LENGTH = 120;
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 1440;
export const MAX_STANDARD_BODY_BYTES = 16_384;
export const MAX_IMPORT_BODY_BYTES = 1_048_576;
export const MAX_IMPORT_TOPICS = 500;
export const MAX_IMPORT_LOGS = 5_000;

const FORBIDDEN_CONTROL_CHARS = /[\r\n\0]/;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function validateSubject(value: unknown): ValidationResult<string> {
  if (typeof value !== "string") {
    return { ok: false, error: "Subject must be a string." };
  }
  if (FORBIDDEN_CONTROL_CHARS.test(value)) {
    return { ok: false, error: "Subject cannot contain line breaks or null characters." };
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > SUBJECT_MAX_LENGTH) {
    return {
      ok: false,
      error: `Subject must be between 1 and ${SUBJECT_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateTopicName(
  value: unknown,
  fieldLabel = "Topic name",
): ValidationResult<string> {
  if (typeof value !== "string") {
    return { ok: false, error: `${fieldLabel} must be a string.` };
  }
  if (FORBIDDEN_CONTROL_CHARS.test(value)) {
    return {
      ok: false,
      error: `${fieldLabel} cannot contain line breaks or null characters.`,
    };
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > TOPIC_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `${fieldLabel} must be between 1 and ${TOPIC_NAME_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateStudiedOn(value: unknown): ValidationResult<string> {
  if (typeof value !== "string" || !isValidDateString(value)) {
    return {
      ok: false,
      error: "studiedOn must be a valid YYYY-MM-DD date between 2000-01-01 and 2100-12-31.",
    };
  }
  return { ok: true, value };
}

export function validateLogType(value: unknown): ValidationResult<LogType> {
  if (value !== "study" && value !== "revision") {
    return { ok: false, error: 'type must be "study" or "revision".' };
  }
  return { ok: true, value };
}

export function validateMinutes(value: unknown): ValidationResult<number> {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < MIN_MINUTES ||
    value > MAX_MINUTES
  ) {
    return {
      ok: false,
      error: `minutes must be a whole number between ${MIN_MINUTES} and ${MAX_MINUTES}.`,
    };
  }
  return { ok: true, value };
}

export function validatePositiveId(
  value: unknown,
  fieldLabel = "id",
): ValidationResult<number> {
  let num: number;
  if (typeof value === "number") {
    num = value;
  } else if (typeof value === "string" && /^\d+$/.test(value)) {
    num = Number(value);
  } else {
    return { ok: false, error: `${fieldLabel} must be a positive integer.` };
  }

  if (!Number.isSafeInteger(num) || num <= 0) {
    return { ok: false, error: `${fieldLabel} must be a positive integer.` };
  }
  return { ok: true, value: num };
}
