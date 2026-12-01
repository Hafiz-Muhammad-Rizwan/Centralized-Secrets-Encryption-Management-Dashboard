export const MAX_SECRET_VALUE_BYTES = 8192;

export const SECRET_TYPES = [
  "API Key",
  "DB Credential",
  "SSH Key",
  "TLS Certificate",
  "OAuth Token",
  "Webhook Secret",
  "IAM Key",
  "API Token",
  "Password",
] as const;

export type SecretType = (typeof SECRET_TYPES)[number];

const encoder = new TextEncoder();

export function secretByteLength(value: string): number {
  return encoder.encode(value).length;
}

export function isSecretType(value: string): value is SecretType {
  return (SECRET_TYPES as readonly string[]).includes(value);
}

export function isDemoCredential(value: string): boolean {
  return value.trim() === "DEMO_ONLY_NOT_A_CREDENTIAL";
}
