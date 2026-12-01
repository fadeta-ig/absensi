export const modalOverlayStyle = {
    position: "fixed" as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: "rgba(15, 23, 42, 0.45)",
    backdropFilter: "blur(4px)",
    display: "flex" as const,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 50,
};

export const modalContentStyle = {
    background: "var(--card)",
    color: "var(--text-primary)",
    borderRadius: "16px",
    width: "100%",
    maxWidth: "500px",
    display: "flex",
    flexDirection: "column" as const,
    boxShadow: "var(--shadow-lg)",
    border: "1px solid var(--border)",
};

export const glassCardStyle = {
    background: "var(--card)",
    color: "var(--text-primary)",
    backdropFilter: "blur(10px)",
    border: "1px solid var(--border)",
    boxShadow: "var(--shadow-sm)",
    borderRadius: "16px",
};

export const transitionStyle = {
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
};
