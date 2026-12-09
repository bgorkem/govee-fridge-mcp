const MIN_SECRET_LENGTH = 8;

/** Remove a secret from text that might be logged or returned to a client. */
export function redact(text: string, secret: string | undefined): string {
  if (!secret || secret.length < MIN_SECRET_LENGTH) return text;
  return text.split(secret).join('[redacted]');
}
