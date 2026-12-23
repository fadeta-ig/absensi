/**
 * Strip HTML tags from a string to prevent XSS.
 */
export function sanitizeString(input: string): string {
    return input
        .replace(/<[^>]*>/g, "")
        .trim();
}

export const DEFAULT_UNSANITIZED_KEYS: ReadonlySet<string> = new Set([
    "password",
    "currentPassword",
    "newPassword",
    "confirmPassword",
]);

/**
 * Recursively sanitize all string values in an object or array.
 * Password fields (and any explicitly skipped keys such as opaque WebAuthn payloads)
 * are preserved verbatim so characters like `<...>` or spaces are not silently mutated.
 */
export function sanitizeObject<T>(
    obj: T,
    skipKeys: ReadonlySet<string> = DEFAULT_UNSANITIZED_KEYS
): T {
    if (Array.isArray(obj)) {
        return obj.map((item) =>
            typeof item === "string" ? sanitizeString(item) : sanitizeObject(item, skipKeys)
        ) as unknown as T;
    }

    if (obj !== null && typeof obj === "object") {
        const result: Record<string, unknown> = {};
        for (const key of Object.keys(obj as Record<string, unknown>)) {
            const value = (obj as Record<string, unknown>)[key];
            if (skipKeys.has(key)) {
                result[key] = value;
            } else if (typeof value === "string") {
                result[key] = sanitizeString(value);
            } else if (value !== null && typeof value === "object") {
                result[key] = sanitizeObject(value, skipKeys);
            } else {
                result[key] = value;
            }
        }
        return result as T;
    }

    return obj;
}
