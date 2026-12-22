import { AppError } from "@/lib/errors";

/**
 * Normalizes mobile numbers before validation & database persistence:
 * - Strips whitespace, dashes, parentheses, dots
 * - Converts Indian +91XXXXXXXXXX / 91XXXXXXXXXX / 0XXXXXXXXXX to canonical 10-digit string
 * - Preserves international numbers with 10-15 digits prefixed by "+"
 */
export function normalizeMobileNumber(input: string): string {
  const trimmed = input.trim();
  const stripped = trimmed.replace(/[\s\-().]/g, "");

  if (!stripped) {
    throw new AppError("INVALID_MOBILE", "Mobile number is required.", 400);
  }

  if (!/^\+?\d+$/.test(stripped)) {
    throw new AppError(
      "INVALID_MOBILE",
      "Mobile number may only contain digits and optional formatting characters (+, -, spaces).",
      400
    );
  }

  // Handle +91 or 91 followed by 10 digits (India)
  if (stripped.startsWith("+91") && stripped.length === 13) {
    return stripped.slice(3);
  }
  if (stripped.startsWith("91") && stripped.length === 12) {
    return stripped.slice(2);
  }
  // Handle leading 0 followed by 10 digits
  if (stripped.startsWith("0") && stripped.length === 11) {
    return stripped.slice(1);
  }

  const digitsOnly = stripped.replace(/^\+/, "");
  if (digitsOnly.length < 10 || digitsOnly.length > 15) {
    throw new AppError(
      "INVALID_MOBILE",
      "Mobile number must contain between 10 and 15 digits.",
      400
    );
  }

  return stripped.startsWith("+") ? `+${digitsOnly}` : digitsOnly;
}

export function maskMobileNumber(mobile: string): string {
  const digits = mobile.replace(/\D/g, "");
  if (digits.length < 6) return "****";
  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 4)}${digits.slice(-2)}`;
}
