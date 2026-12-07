import z from "zod"

export const usernameValidator = z
  .string()
  .min(2, "Name is too short")
  .max(20, "Username cannot exceed 20 characters")

// Codes are six digits; spaces or dashes from a paste are dropped first.
export const inviteCodeValidator = z.preprocess(
  (v) => String(v ?? "").replace(/\D/g, ""),
  z.string().length(6, "The code has six digits"),
)
