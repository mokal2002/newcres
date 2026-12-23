export const INDIAN_PINCODE_REGEX = /^[1-9][0-9]{5}$/;

export function isValidIndianPinCode(pin: string): boolean {
  return INDIAN_PINCODE_REGEX.test(pin.trim());
}

export function normalizePinCodes(input: unknown): {
  valid: string[];
  invalid: string[];
} {
  const rawList = Array.isArray(input)
    ? input.map((v) => String(v))
    : typeof input === "string"
      ? input.split(/[\s,;]+/)
      : [];

  const validSet = new Set<string>();
  const invalid: string[] = [];

  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (isValidIndianPinCode(trimmed)) {
      validSet.add(trimmed);
    } else {
      invalid.push(trimmed);
    }
  }

  return { valid: Array.from(validSet), invalid };
}

/**
 * Resolves effective Indian PIN codes where a service is available.
 * - If service.inheritProviderPinCodes is false, only service.servicePinCodes apply.
 * - If true, merges provider.servicePinCodes and service.servicePinCodes (or uses provider's if service's is empty).
 * - Returns [] if neither service nor provider has configured PIN restrictions.
 */
export function getEffectiveServicePinCodes(
  service: { servicePinCodes?: string[] | null; inheritProviderPinCodes?: boolean | null },
  provider?: { servicePinCodes?: string[] | null } | null
): string[] {
  const svcPins = (service.servicePinCodes ?? []).filter(isValidIndianPinCode);
  const inherit = service.inheritProviderPinCodes !== false;
  if (!inherit) {
    return Array.from(new Set(svcPins));
  }
  const provPins = (provider?.servicePinCodes ?? []).filter(isValidIndianPinCode);
  return Array.from(new Set([...provPins, ...svcPins]));
}

export function isServiceAvailableInPinCode(
  pinCode: string | null | undefined,
  service: { servicePinCodes?: string[] | null; inheritProviderPinCodes?: boolean | null },
  provider?: { servicePinCodes?: string[] | null } | null
): { available: boolean; effectivePinCodes: string[] } {
  const effectivePinCodes = getEffectiveServicePinCodes(service, provider);
  if (effectivePinCodes.length === 0) {
    return { available: true, effectivePinCodes };
  }
  const normalized = (pinCode ?? "").trim();
  if (!isValidIndianPinCode(normalized)) {
    return { available: false, effectivePinCodes };
  }
  return { available: effectivePinCodes.includes(normalized), effectivePinCodes };
}
