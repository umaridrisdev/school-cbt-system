const EXAMPLE_PASSWORD = "ChangeMe-Now-123";

export function validateSeedAdminCredentials(username: string, password: string) {
  const normalizedUsername = username.trim().toLowerCase();
  if (!normalizedUsername) throw new Error("Set SEED_ADMIN_USERNAME to a non-default administrator username.");
  if (normalizedUsername === "admin") throw new Error('SEED_ADMIN_USERNAME cannot be "admin".');
  if (password.length < 12) throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters.");
  const normalizedPassword = password.trim().toLowerCase();
  const isPlaceholder = password === EXAMPLE_PASSWORD
    || /^(?:change[\W_]*me|replace[\W_]*me|your[\W_]*password|placeholder|example|default|password|admin1234)/.test(normalizedPassword);
  if (isPlaceholder) throw new Error("SEED_ADMIN_PASSWORD cannot be a placeholder or example value.");
}
