import crypto from "crypto";

export const INTERNAL_FILE_SECRET = crypto.randomBytes(32).toString("hex");
