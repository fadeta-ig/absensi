const AUTH_REDIRECT_MESSAGE_KEY = "authRedirectMessage";

export function storeAuthRedirectMessage(message: string) {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(AUTH_REDIRECT_MESSAGE_KEY, message);
    } catch {
        // Storage blocked/unavailable should never break auth redirects.
    }
}

export function consumeAuthRedirectMessage(): string | null {
    if (typeof window === "undefined") return null;
    try {
        const message = window.sessionStorage.getItem(AUTH_REDIRECT_MESSAGE_KEY);
        if (message) window.sessionStorage.removeItem(AUTH_REDIRECT_MESSAGE_KEY);
        return message;
    } catch {
        return null;
    }
}
