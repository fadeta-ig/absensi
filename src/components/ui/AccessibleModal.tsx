"use client";

import { MouseEvent, ReactNode, useEffect, useRef } from "react";

type AccessibleModalProps = {
    children: ReactNode;
    onClose: () => void;
    ariaLabel: string;
    className?: string;
    overlayClassName?: string;
    disableClose?: boolean;
    closeOnBackdrop?: boolean;
};

const FOCUSABLE_SELECTOR =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Reference-counted background scroll lock agar modal bertumpuk (nested) tidak membuka kunci terlalu dini.
let activeModalScrollLocks = 0;
let savedHtmlOverflow = "";
let savedBodyOverflow = "";
let savedHtmlOverscroll = "";
let savedBodyOverscroll = "";

function lockBackgroundScroll() {
    if (typeof document === "undefined") return;
    if (activeModalScrollLocks === 0) {
        savedHtmlOverflow = document.documentElement.style.overflow;
        savedBodyOverflow = document.body.style.overflow;
        savedHtmlOverscroll = document.documentElement.style.overscrollBehavior;
        savedBodyOverscroll = document.body.style.overscrollBehavior;

        document.documentElement.style.overflow = "hidden";
        document.body.style.overflow = "hidden";
        document.documentElement.style.overscrollBehavior = "none";
        document.body.style.overscrollBehavior = "none";
    }
    activeModalScrollLocks += 1;
}

function unlockBackgroundScroll() {
    if (typeof document === "undefined" || activeModalScrollLocks === 0) return;
    activeModalScrollLocks -= 1;
    if (activeModalScrollLocks === 0) {
        document.documentElement.style.overflow = savedHtmlOverflow;
        document.body.style.overflow = savedBodyOverflow;
        document.documentElement.style.overscrollBehavior = savedHtmlOverscroll;
        document.body.style.overscrollBehavior = savedBodyOverscroll;
    }
}

export default function AccessibleModal({
    children,
    onClose,
    ariaLabel,
    className = "",
    overlayClassName = "",
    disableClose = false,
    closeOnBackdrop = true,
}: AccessibleModalProps) {
    const dialogRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    // Kunci scroll halaman di belakang modal agar sentuhan/gulir mobile tidak menggeser latar belakang.
    useEffect(() => {
        lockBackgroundScroll();
        return () => {
            unlockBackgroundScroll();
        };
    }, []);

    // Focus management on mount and unmount ONLY
    useEffect(() => {
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const focusTimer = window.setTimeout(() => {
            if (!dialogRef.current) return;
            // If user has already focused an element inside the dialog, do not steal focus!
            if (dialogRef.current.contains(document.activeElement)) return;

            const focusable = dialogRef.current.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
            (focusable ?? dialogRef.current)?.focus();
        }, 0);

        return () => {
            window.clearTimeout(focusTimer);
            previousFocus?.focus();
        };
    }, []);

    // Keyboard navigation (Tab trapping and Escape)
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                if (!disableClose) onCloseRef.current();
                return;
            }

            if (event.key !== "Tab" || !dialogRef.current) return;

            const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
            if (focusable.length === 0) {
                event.preventDefault();
                dialogRef.current.focus();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };

        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [disableClose]);

    const handleOverlayClick = (event: MouseEvent<HTMLDivElement>) => {
        if (!closeOnBackdrop || disableClose || event.target !== event.currentTarget) return;
        onClose();
    };

    return (
        <div className={`modal-overlay ${overlayClassName}`} onMouseDown={handleOverlayClick}>
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label={ariaLabel}
                tabIndex={-1}
                className={`modal-content ${className}`}
                onMouseDown={(event) => event.stopPropagation()}
            >
                {children}
            </div>
        </div>
    );
}
